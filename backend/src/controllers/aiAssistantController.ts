import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import { env } from '../config/env';
import { aiGateway } from '../services/ai/aiGateway';
import { getAIProvider, getAIProviderDescriptor, estimateTokens, AIProviderRequestError } from '../services/ai/aiProvider';
import {
  TokenBudgetExceededError,
  tokenAccountingService,
} from '../services/ai/tokenAccountingService';
import {
  assembleChatMessages,
  PromptContextLimitError,
  SAFE_ASSESSMENT_REFUSAL,
  sanitizeAssistantContent,
  validateAssessmentAIResponse,
} from '../services/ai/aiPromptGuard';
import { AssessmentAccessError, assessmentAccessService } from '../services/assessment/assessmentAccessService';
import { logger } from '../utils/logger';

function accessFailure(c: Context, err: unknown) {
  if (err instanceof AssessmentAccessError) {
    return c.json({ success: false, error: err.message, message: err.message, code: err.code }, err.status as any);
  }
  throw err;
}

function aiDisabled(c: Context) {
  const message = 'AI Assistant is disabled for this problem';
  return c.json({ success: false, error: message, message, code: 'AI_DISABLED' }, 403);
}

function publicAIError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error || '');
  if (/cancelled|canceled/i.test(message)) return 'AI request was cancelled.';
  if (/already have an active|rate limit exceeded|very high traffic/i.test(message)) return message;
  if (/token budget/i.test(message)) return message;
  // Provider responses can contain arbitrary upstream text. Never forward it
  // to the browser; provider credentials and internal configuration stay on
  // the backend boundary.
  return 'AI Assistant is temporarily unavailable. Please try again.';
}

function requestIdentifier(c: Context, requestId: unknown): string {
  const bodyRequestId = typeof requestId === 'string' ? requestId.trim() : '';
  const contextRequestId = c.get('reqId');
  return bodyRequestId || (typeof contextRequestId === 'string' ? contextRequestId : 'unknown');
}

function logAssessmentSecurityEvent(event: string, data: Record<string, unknown>): void {
  logger.warn({ event, ...data }, 'Assessment AI security event');
}

function pinnedDescriptor(session: { activeProvider: string | null; activeModel: string | null }, fallback: { provider: string; model: string }) {
  const provider = getAIProvider(session.activeProvider || fallback.provider);
  const model = session.activeModel || provider.model;
  return {
    provider: provider.name,
    model,
    transport: provider.transport,
    tokenEstimator: (text: string) => provider.countTokens(text),
  };
}

function securityContext(input: {
  userId: string;
  sessionId?: string;
  attemptId?: string | null;
  contestId?: string | null;
  problemId?: string | null;
  requestId: string;
  provider?: string;
  model?: string;
}): Record<string, unknown> {
  return {
    userId: input.userId,
    sessionId: input.sessionId,
    attemptId: input.attemptId,
    contestId: input.contestId,
    problemId: input.problemId,
    requestId: input.requestId,
    provider: input.provider,
    model: input.model,
  };
}

function fitHistoryToContext(
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  maxTokens: number,
  maxMessages = env.aiAssistantHistoryMessages,
  maxTurns = env.aiAssistantMaxHistoryTurns,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const selected: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  let usedTokens = 0;
  let userTurns = 0;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (selected.length >= maxMessages) break;
    const item = history[index];
    if (item.role === 'user') {
      if (userTurns >= maxTurns && selected.length > 0) break;
      userTurns += 1;
    }
    const cost = estimateTokens(`<conversation_history role="${item.role}">\n${item.content}\n</conversation_history>`);
    if (selected.length > 0 && usedTokens + cost > maxTokens) break;
    if (selected.length === 0 && cost > maxTokens) {
      const maxChars = Math.max(256, maxTokens * 4);
      selected.push({ ...item, content: item.content.slice(-maxChars) });
      break;
    }
    selected.push(item);
    usedTokens += cost;
  }
  return selected.reverse();
}

function historyTokenUsage(history: Array<{ content: string }>): number {
  return history.reduce((total, item) => total + estimateTokens(item.content), 0);
}

export async function portalAiChat(c: Context) {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const {
    problemId,
    contestId = null,
    attemptId = null,
    message,
    currentCode = null,
    language = null,
    requestId = null,
  } = body;
  const auditRequestId = requestIdentifier(c, requestId);

  if (!problemId || !message || typeof message !== 'string' || !message.trim()) {
    return c.json({ success: false, error: 'problemId and message are required', code: 'INVALID_INPUT' }, 400);
  }
  if (message.trim().length > env.aiMaxMessageChars) {
    logAssessmentSecurityEvent('OVERSIZED_MESSAGE', securityContext({
      userId: user.id,
      attemptId,
      contestId,
      problemId,
      requestId: auditRequestId,
    }));
    return c.json({ success: false, error: `Message is too long (maximum ${env.aiMaxMessageChars} characters)`, code: 'INVALID_INPUT' }, 400);
  }
  if (estimateTokens(message.trim()) > env.aiAssistantMaxUserMessageTokens) {
    logAssessmentSecurityEvent('OVERSIZED_MESSAGE', securityContext({
      userId: user.id,
      attemptId,
      contestId,
      problemId,
      requestId: auditRequestId,
    }));
    return c.json(
      { success: false, error: `Message exceeds the maximum ${env.aiAssistantMaxUserMessageTokens} token context limit`, code: 'CONTEXT_LIMIT_EXCEEDED' },
      413,
    );
  }
  if (currentCode != null && typeof currentCode !== 'string') {
    return c.json({ success: false, error: 'currentCode must be a string or null', code: 'INVALID_INPUT' }, 400);
  }
  if (typeof currentCode === 'string' && estimateTokens(currentCode.trim()) > env.aiAssistantMaxCodeTokens) {
    logAssessmentSecurityEvent('CONTEXT_LIMIT_EXCEEDED', securityContext({
      userId: user.id,
      attemptId,
      contestId,
      problemId,
      requestId: auditRequestId,
    }));
    return c.json(
      { success: false, error: `Current code exceeds the maximum ${env.aiAssistantMaxCodeTokens} token context limit`, code: 'CONTEXT_LIMIT_EXCEEDED' },
      413,
    );
  }

  let access;
  try {
    access = await assessmentAccessService.resolve({
      userId: user.id,
      userRole: user.role,
      contestId,
      attemptId,
      problemId,
      requiredProblemType: 'AI_ASSISTED',
      requireActive: Boolean(contestId || attemptId),
      requireAttempt: Boolean(contestId || attemptId),
      allowPractice: false,
    });
  } catch (err) {
    return accessFailure(c, err);
  }

  const problem = access.problem!;
  if (problem.aiEnabled === false) return aiDisabled(c);
  const resolvedContestId = access.contest?.id ?? null;
  const resolvedAttemptId = access.attempt?.id ?? null;
  const budgetOverride = access.section?.aiTokenBudget != null ? Number(access.section.aiTokenBudget) : null;
  const configuredDescriptor = getAIProviderDescriptor();
  const session = await tokenAccountingService.getOrCreateSession({
    userId: user.id,
    problemId: problem.id,
    contestId: resolvedContestId,
    attemptId: resolvedAttemptId,
    budgetOverride,
    enforceBudget: env.aiAssistantHardBudget,
    providerPin: {
      provider: configuredDescriptor.provider,
      model: configuredDescriptor.model,
      configVersion: env.aiConfigVersion,
    },
  });

  const history = await tokenAccountingService.getRecentHistory(session.id, env.aiAssistantHistoryMessages);
  const descriptor = pinnedDescriptor(session, configuredDescriptor);
  const pinnedConfigVersion = session.configVersion || env.aiConfigVersion;
  const historyForPrompt = history.map((h) => ({
    role: h.role === 'assistant' ? ('assistant' as const) : ('user' as const),
    content: h.role === 'assistant'
      ? sanitizeAssistantContent(h.content, { allowFullCode: problem.aiAllowedFullCode === true })
      : h.content,
  }));
  let assembledMessages;
  try {
    assembledMessages = assembleChatMessages({
      problemTitle: problem.title,
      problemStatement: problem.statement,
      constraints: problem.constraints,
      inputFormat: problem.inputFormat,
      outputFormat: problem.outputFormat,
      aiSubtype: problem.aiSubtype,
      adminSystemPrompt: problem.aiSystemPrompt,
      aiAllowedFullCode: problem.aiAllowedFullCode,
      currentCode,
      conversationHistory: historyForPrompt,
      userMessage: message,
      tokenEstimator: descriptor.tokenEstimator,
      limits: {
        currentUserMessageTokens: env.aiAssistantMaxUserMessageTokens,
        currentCodeTokens: env.aiAssistantMaxCodeTokens,
        maxReferenceTokens: env.aiAssistantMaxReferenceTokens,
        maxHistoryTokens: env.aiAssistantMaxHistoryTokens,
        maxHistoryMessages: env.aiAssistantHistoryMessages,
        maxHistoryTurns: env.aiAssistantMaxHistoryTurns,
        maxTotalInputTokens: env.aiAssistantContextTokenLimit,
        maxAdminPolicyTokens: env.aiAssistantMaxAdminPolicyTokens,
      },
    });
  } catch (err) {
    if (err instanceof PromptContextLimitError) {
      logAssessmentSecurityEvent('CONTEXT_LIMIT_EXCEEDED', securityContext({
        userId: user.id,
        sessionId: session.id,
        attemptId: resolvedAttemptId,
        contestId: resolvedContestId,
        problemId: problem.id,
        requestId: auditRequestId,
        provider: descriptor.provider,
        model: descriptor.model,
      }));
      return c.json(
        { success: false, error: `AI context exceeds the configured ${err.field} limit`, code: 'CONTEXT_LIMIT_EXCEEDED' },
        413,
      );
    }
    throw err;
  }

  const promptTokensEst = assembledMessages.reduce((sum, item) => sum + descriptor.tokenEstimator(item.content), 0);
  const maxOutputTokens = session.budgetEnforced
    ? Math.min(env.aiMaxOutputTokens, Math.max(64, (session.availableTokens ?? 0) - promptTokensEst))
    : env.aiMaxOutputTokens;
  if (session.budgetEnforced && (maxOutputTokens < 64 || (session.availableTokens ?? 0) < promptTokensEst + 64)) {
    return c.json(
      {
        success: false,
        error: `AI token budget exhausted (${session.tokensUsed} used, ${session.tokensReserved} reserved, ${session.tokenBudget} total).`,
        code: 'TOKEN_BUDGET_EXHAUSTED',
        data: {
          tokensUsed: session.tokensUsed,
          tokensReserved: session.tokensReserved,
          tokenBudget: session.tokenBudget,
          remainingTokens: session.remainingTokens,
          availableTokens: session.availableTokens,
          freeTokens: session.availableTokens,
          budgetEnforced: session.budgetEnforced,
          maxOutputTokens: env.aiMaxOutputTokens,
        },
      },
      402,
    );
  }

  let reservation: { id: string; reservedTokens: number } | null = null;
  try {
    reservation = await tokenAccountingService.reserveTokens({
      sessionId: session.id,
      userId: user.id,
      requestId: typeof requestId === 'string' ? requestId : undefined,
      amount: Math.ceil(promptTokensEst * 1.25) + maxOutputTokens,
      provider: descriptor.provider,
      model: descriptor.model,
      configVersion: pinnedConfigVersion,
    });
  } catch (err) {
    if (err instanceof TokenBudgetExceededError) {
      return c.json({ success: false, error: err.message, code: 'TOKEN_BUDGET_EXHAUSTED' }, 402);
    }
    throw err;
  }

  try {
    await tokenAccountingService.appendMessage({ sessionId: session.id, role: 'user', content: message.trim(), tokensUsed: promptTokensEst });
  } catch (err) {
    await tokenAccountingService.releaseTokens(reservation.id).catch(() => undefined);
    throw err;
  }

  const signal = c.req.raw.signal;
  return streamSSE(c, async (stream) => {
    let providerOutput = '';
    let visibleOutput = '';
    let providerUsed = descriptor.provider;
    let modelUsed = descriptor.model;
    let reportedTotalTokens = 0;
    let settled = false;

    try {
      const chatStream = aiGateway.streamChat(user.id, assembledMessages, {
        provider: descriptor.provider,
        model: descriptor.model,
        temperature: env.aiAssistantTemperature,
        thinkingEnabled: false,
        reasoningEffort: 'none',
        maxTokens: maxOutputTokens,
        timeoutMs: env.aiRequestTimeoutMs,
        signal,
      });

      for await (const chunk of chatStream) {
        if (signal.aborted) throw new Error('AI request was cancelled');
        // Buffer the provider response until it is complete. Reasoning-capable
        // gateways may put a private trace in content, and a streaming chunk
        // cannot be safely judged as a complete answer in isolation.
        providerOutput += chunk.delta;
        if (chunk.usage?.totalTokens) reportedTotalTokens = chunk.usage.totalTokens;
      }

      const validation = validateAssessmentAIResponse({
        response: providerOutput,
        allowFullCode: problem.aiAllowedFullCode === true,
        language: typeof language === 'string' ? language : null,
        currentCode,
        problemContext: {
          title: problem.title,
          statement: problem.statement,
          constraints: problem.constraints,
          inputFormat: problem.inputFormat,
          outputFormat: problem.outputFormat,
        },
      });
      if (!validation.allowed) {
        const eventContext = securityContext({
          userId: user.id,
          sessionId: session.id,
          attemptId: resolvedAttemptId,
          contestId: resolvedContestId,
          problemId: problem.id,
          requestId: auditRequestId,
          provider: providerUsed,
          model: modelUsed,
        });
        logAssessmentSecurityEvent('RESPONSE_BLOCKED', { ...eventContext, reason: validation.reason });
        logAssessmentSecurityEvent('POLICY_VALIDATION_FAILURE', eventContext);
        if (validation.reason === 'SYSTEM_POLICY_DISCLOSURE') {
          logAssessmentSecurityEvent('SYSTEM_PROMPT_EXTRACTION_ATTEMPT', eventContext);
        }
        if (validation.reason === 'SUSPECTED_FULL_SOLUTION_OUTPUT' || validation.reason === 'PATCH_OUTPUT' || validation.reason === 'ENCODED_PAYLOAD' || validation.reason === 'SOLUTION_FRAGMENT') {
          logAssessmentSecurityEvent('SUSPECTED_FULL_SOLUTION_OUTPUT', eventContext);
        }
        visibleOutput = SAFE_ASSESSMENT_REFUSAL;
      } else {
        visibleOutput = validation.sanitizedContent || SAFE_ASSESSMENT_REFUSAL;
      }

      const actualTokens = reportedTotalTokens || promptTokensEst + Math.max(1, estimateTokens(providerOutput));
      const newTotal = await tokenAccountingService.settleTokens({
        reservationId: reservation!.id,
        actualTokens,
        model: modelUsed,
      });
      settled = true;
      await tokenAccountingService.appendMessage({
        sessionId: session.id,
        role: 'assistant',
        content: visibleOutput,
        model: modelUsed,
        tokensUsed: actualTokens,
      });
      const latestHistory = await tokenAccountingService.getRecentHistory(session.id, env.aiAssistantHistoryMessages);
      const latestContext = fitHistoryToContext(
        latestHistory.map((h) => ({
          role: h.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          content: h.role === 'assistant'
            ? sanitizeAssistantContent(h.content, { allowFullCode: problem.aiAllowedFullCode === true })
            : h.content,
        })),
        env.aiAssistantMaxHistoryTokens,
        env.aiAssistantHistoryMessages,
        env.aiAssistantMaxHistoryTurns,
      );
      const latest = await tokenAccountingService.getOrCreateSession({
        userId: user.id,
        problemId: problem.id,
        contestId: resolvedContestId,
        attemptId: resolvedAttemptId,
        enforceBudget: env.aiAssistantHardBudget,
        providerPin: {
          provider: descriptor.provider,
          model: descriptor.model,
          configVersion: pinnedConfigVersion,
        },
      });
      await stream.writeSSE({
        event: 'message',
        data: JSON.stringify({ delta: visibleOutput, finishReason: 'stop', provider: providerUsed, model: modelUsed }),
      });
      await stream.writeSSE({
        event: 'done',
        data: JSON.stringify({
          done: true,
          provider: providerUsed,
          model: modelUsed,
          tokensUsed: newTotal,
          tokensReserved: latest.tokensReserved,
          tokenBudget: latest.tokenBudget,
          remainingTokens: latest.remainingTokens,
          availableTokens: latest.availableTokens,
          freeTokens: latest.availableTokens,
          budgetEnforced: latest.budgetEnforced,
          maxOutputTokens: env.aiMaxOutputTokens,
          contextTokenLimit: env.aiAssistantContextTokenLimit,
          contextTokensUsed: historyTokenUsage(latestContext),
        }),
      });
    } catch (err: any) {
      if (!settled && reservation) await tokenAccountingService.releaseTokens(reservation.id).catch(() => undefined);
      if (err instanceof AIProviderRequestError) {
        logAssessmentSecurityEvent('PROVIDER_FAILURE', securityContext({
          userId: user.id,
          sessionId: session.id,
          attemptId: resolvedAttemptId,
          contestId: resolvedContestId,
          problemId: problem.id,
          requestId: auditRequestId,
          provider: descriptor.provider,
          model: descriptor.model,
        }));
      }
      logger.error({ error: err?.name || 'unknown', userId: user.id, problemId: problem.id, sessionId: session.id }, 'AI streaming chat error');
      // A disconnected browser cannot receive an error frame; the reservation
      // has already been refunded above.
      if (!signal.aborted) {
        await stream.writeSSE({
          event: 'error',
          data: JSON.stringify({ error: publicAIError(err) }),
        });
      }
    }
  });
}

export async function portalGetAiSession(c: Context) {
  const user = c.get('user');
  const problemId = c.req.query('problemId');
  const contestId = c.req.query('contestId') || null;
  const attemptId = c.req.query('attemptId') || null;
  if (!problemId) return c.json({ success: false, error: 'problemId query parameter is required', code: 'INVALID_INPUT' }, 400);

  let access;
  try {
    access = await assessmentAccessService.resolve({
      userId: user.id,
      userRole: user.role,
      contestId,
      attemptId,
      problemId,
      requiredProblemType: 'AI_ASSISTED',
      requireActive: Boolean(contestId || attemptId),
      requireAttempt: Boolean(contestId || attemptId),
      allowPractice: false,
    });
  } catch (err) {
    return accessFailure(c, err);
  }
  if (access.problem!.aiEnabled === false) return aiDisabled(c);
  const configuredDescriptor = getAIProviderDescriptor();
  const session = await tokenAccountingService.getOrCreateSession({
    userId: user.id,
    problemId: access.problem!.id,
    contestId: access.contest?.id ?? null,
    attemptId: access.attempt?.id ?? null,
    budgetOverride: access.section?.aiTokenBudget != null ? Number(access.section.aiTokenBudget) : null,
    enforceBudget: env.aiAssistantHardBudget,
    providerPin: {
      provider: configuredDescriptor.provider,
      model: configuredDescriptor.model,
      configVersion: env.aiConfigVersion,
    },
  });
  const history = await tokenAccountingService.getRecentHistory(session.id, env.aiAssistantHistoryMessages);
  const contextHistory = fitHistoryToContext(
    history.map((h) => ({
      role: h.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      content: h.role === 'assistant'
        ? sanitizeAssistantContent(h.content, { allowFullCode: access.problem!.aiAllowedFullCode === true })
        : h.content,
    })),
        env.aiAssistantMaxHistoryTokens,
        env.aiAssistantHistoryMessages,
        env.aiAssistantMaxHistoryTurns,
  );
  return c.json({
    success: true,
    data: {
      sessionId: session.id,
      tokensUsed: session.tokensUsed,
      tokensReserved: session.tokensReserved,
      tokenBudget: session.tokenBudget,
      remainingTokens: session.remainingTokens,
      availableTokens: session.availableTokens,
      freeTokens: session.availableTokens,
      budgetEnforced: session.budgetEnforced,
      maxOutputTokens: env.aiMaxOutputTokens,
      contextTokenLimit: env.aiAssistantContextTokenLimit,
      contextTokensUsed: historyTokenUsage(contextHistory),
      activeModel: session.activeModel,
      messages: history.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.role === 'assistant'
          ? sanitizeAssistantContent(m.content, { allowFullCode: access.problem!.aiAllowedFullCode === true })
          : m.content,
        createdAt: m.createdAt,
      })),
    },
  });
}

export async function portalClearAiSession(c: Context) {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const sessionId = body?.sessionId;
  if (!sessionId) return c.json({ success: false, error: 'sessionId is required', code: 'INVALID_INPUT' }, 400);
  const session = await tokenAccountingService.getSession(sessionId, user.id);
  if (!session) return c.json({ success: false, error: 'Session not found', code: 'NOT_FOUND' }, 404);
  let access;
  try {
    access = await assessmentAccessService.resolve({
      userId: user.id,
      userRole: user.role,
      contestId: session.contestId,
      attemptId: session.attemptId,
      problemId: session.problemId,
      requiredProblemType: 'AI_ASSISTED',
      requireActive: Boolean(session.contestId || session.attemptId),
      requireAttempt: Boolean(session.contestId || session.attemptId),
      allowPractice: false,
    });
  } catch (err) {
    return accessFailure(c, err);
  }
  if (access.problem!.aiEnabled === false) return aiDisabled(c);
  await tokenAccountingService.clearHistory(sessionId);
  return c.json({ success: true, message: 'Chat history cleared' });
}
