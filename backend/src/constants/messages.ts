export const errorCodes = {
  validationError: 'VALIDATION_ERROR',
  unauthorized: 'UNAUTHORIZED',
  forbidden: 'FORBIDDEN',
  internalError: 'INTERNAL_ERROR',
  notFound: 'NOT_FOUND',
  conflict: 'CONFLICT',
  rateLimitExceeded: 'RATE_LIMIT_EXCEEDED',

  userNotFound: 'USER_NOT_FOUND',
  emailTaken: 'EMAIL_TAKEN',
  usernameTaken: 'USERNAME_TAKEN',
  phoneTaken: 'PHONE_TAKEN',
  invalidCredentials: 'INVALID_CREDENTIALS',
  accountDisabled: 'ACCOUNT_DISABLED',
  passwordMismatch: 'PASSWORD_MISMATCH',
  cannotModifySelf: 'CANNOT_MODIFY_SELF',

  problemNotFound: 'PROBLEM_NOT_FOUND',
  slugExists: 'SLUG_EXISTS',
  problemInUse: 'PROBLEM_IN_USE',
  testCaseNotFound: 'TEST_CASE_NOT_FOUND',

  contestNotFound: 'CONTEST_NOT_FOUND',
  contestNotRunning: 'CONTEST_NOT_RUNNING',
  contestEnded: 'CONTEST_ENDED',
  contestFull: 'CONTEST_FULL',
  registrationClosed: 'REGISTRATION_CLOSED',
  notRegistered: 'NOT_REGISTERED',
  alreadyRegistered: 'ALREADY_REGISTERED',
  problemNotInContest: 'PROBLEM_NOT_IN_CONTEST',

  submissionNotFound: 'SUBMISSION_NOT_FOUND',
  unsupportedLanguage: 'UNSUPPORTED_LANGUAGE',
  judgeUnavailable: 'JUDGE_UNAVAILABLE',

  editorialNotFound: 'EDITORIAL_NOT_FOUND',
  editorialExists: 'EDITORIAL_EXISTS',

  // Gmail → Calendar sync
  gmailNotConnected: 'GMAIL_NOT_CONNECTED',
  gmailSyncFailed: 'GMAIL_SYNC_FAILED',
  emailNotFound: 'EMAIL_NOT_FOUND',
  calendarSyncFailed: 'CALENDAR_SYNC_FAILED',
  groqParsingFailed: 'GROQ_PARSING_FAILED',
  alreadySynced: 'ALREADY_SYNCED',
} as const;

export type ErrorCode = (typeof errorCodes)[keyof typeof errorCodes];

export const errorMessages: Record<string, string> = {
  [errorCodes.validationError]: 'Invalid request data.',
  [errorCodes.unauthorized]: 'Unauthorized access.',
  [errorCodes.forbidden]: 'Forbidden access.',
  [errorCodes.internalError]: 'An internal server error occurred.',
  [errorCodes.notFound]: 'Resource not found.',
  [errorCodes.conflict]: 'Resource conflict.',
  [errorCodes.rateLimitExceeded]: 'Too many requests. Please slow down.',

  [errorCodes.userNotFound]: 'User not found.',
  [errorCodes.emailTaken]: 'Email is already in use.',
  [errorCodes.usernameTaken]: 'Username is already in use.',
  [errorCodes.phoneTaken]: 'Phone number is already in use.',
  [errorCodes.invalidCredentials]: 'Invalid credentials provided.',
  [errorCodes.accountDisabled]: 'This account has been deactivated.',
  [errorCodes.passwordMismatch]: 'Current password is incorrect.',
  [errorCodes.cannotModifySelf]: 'You cannot perform this action on your own account.',

  [errorCodes.problemNotFound]: 'Problem not found.',
  [errorCodes.slugExists]: 'The requested slug already exists.',
  [errorCodes.problemInUse]: 'Problem is used in a contest and cannot be deleted.',
  [errorCodes.testCaseNotFound]: 'Test case not found.',

  [errorCodes.contestNotFound]: 'Contest not found.',
  [errorCodes.contestNotRunning]: 'Contest is not currently running.',
  [errorCodes.contestEnded]: 'Contest has already ended.',
  [errorCodes.contestFull]: 'Contest has reached the maximum number of participants.',
  [errorCodes.registrationClosed]: 'Registration for this contest is closed.',
  [errorCodes.notRegistered]: 'You are not registered for this contest.',
  [errorCodes.alreadyRegistered]: 'You are already registered for this contest.',
  [errorCodes.problemNotInContest]: 'This problem is not part of the contest.',

  [errorCodes.submissionNotFound]: 'Submission not found.',
  [errorCodes.unsupportedLanguage]: 'This programming language is not supported.',
  [errorCodes.judgeUnavailable]: 'Code execution service is temporarily unavailable.',

  [errorCodes.editorialNotFound]: 'Editorial not found.',
  [errorCodes.editorialExists]: 'An editorial already exists for this problem.',

  // Gmail → Calendar sync
  [errorCodes.gmailNotConnected]: 'Gmail account not connected. Please link your Google account first.',
  [errorCodes.gmailSyncFailed]: 'Failed to sync emails from Gmail.',
  [errorCodes.emailNotFound]: 'Email not found.',
  [errorCodes.calendarSyncFailed]: 'Failed to sync event to Google Calendar.',
  [errorCodes.groqParsingFailed]: 'Failed to parse email with AI.',
  [errorCodes.alreadySynced]: 'This event has already been synced to Google Calendar.',
};

export const successMessages = {
  // Auth
  loggedIn: 'Successfully logged in.',
  registered: 'Successfully registered.',
  profileFetched: 'Profile fetched successfully.',
  passwordChanged: 'Password changed successfully.',

  // User
  usersListed: 'Users fetched successfully.',
  userStatsFetched: 'User statistics fetched successfully.',
  userFetched: 'User fetched successfully.',
  userCreated: 'User created successfully.',
  userUpdated: 'User updated successfully.',
  userDeleted: 'User deleted successfully.',
  userStatusUpdated: 'User status updated successfully.',
  userRoleUpdated: 'User role updated successfully.',
  leaderboardFetched: 'Leaderboard fetched successfully.',
  activityFetched: 'Activity fetched successfully.',
  rankFetched: 'Rank fetched successfully.',

  // Problem
  problemsListed: 'Problems fetched successfully.',
  problemFetched: 'Problem fetched successfully.',
  problemCreated: 'Problem created successfully.',
  problemUpdated: 'Problem updated successfully.',
  problemDeleted: 'Problem deleted successfully.',
  tagsFetched: 'Tags fetched successfully.',
  solvedFetched: 'Solved problems fetched successfully.',
  testCaseCreated: 'Test case created successfully.',
  testCasesFetched: 'Test cases fetched successfully.',
  testCaseUpdated: 'Test case updated successfully.',
  testCaseDeleted: 'Test case deleted successfully.',
  testCaseGenerationQueued: 'Test case generation started.',

  // Contest
  contestsListed: 'Contests fetched successfully.',
  contestFetched: 'Contest fetched successfully.',
  contestCreated: 'Contest created successfully.',
  contestUpdated: 'Contest updated successfully.',
  contestDeleted: 'Contest deleted successfully.',
  contestStatusUpdated: 'Contest status updated successfully.',
  registeredForContest: 'Successfully registered for the contest.',
  unregisteredFromContest: 'Successfully unregistered from the contest.',
  problemAddedToContest: 'Problem added to contest successfully.',
  problemRemovedFromContest: 'Problem removed from contest successfully.',
  participantsFetched: 'Participants fetched successfully.',

  // Submission
  submissionsListed: 'Submissions fetched successfully.',
  submissionFetched: 'Submission fetched successfully.',
  submissionCreated: 'Submission created successfully.',
  submissionDeleted: 'Submission deleted successfully.',
  submissionRejudged: 'Submission queued for rejudging.',
  codeExecuted: 'Code executed successfully.',

  // Editorial
  editorialsListed: 'Editorials fetched successfully.',
  editorialFetched: 'Editorial fetched successfully.',
  editorialCreated: 'Editorial created successfully.',

  // Analytics
  analyticsFetched: 'Analytics fetched successfully.',

  // Gmail → Calendar sync
  gmailConnected: 'Gmail account connected successfully.',
  gmailDisconnected: 'Gmail account disconnected.',
  emailsFetched: 'Emails fetched successfully.',
  eventsFetched: 'Events fetched successfully.',
  emailsParsed: 'Emails parsed successfully.',
  calendarSynced: 'Events synced to Google Calendar.',
  syncStatusFetched: 'Sync status fetched successfully.',
  syncStatsFetched: 'Sync stats fetched successfully.',
};
