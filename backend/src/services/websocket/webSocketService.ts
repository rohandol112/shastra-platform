import { Server as HttpServer } from 'http';
import { Server } from 'socket.io';
import { kafkaService, KAFKA_TOPICS } from '../messaging/kafkaService';
import { env } from '../../config/env';
import { logger } from '../../utils/logger';
import { verifyToken } from '../../middlewares/authMiddleware';

class WebSocketService {
  private io: Server | null = null;
  private userSockets = new Map<string, Set<string>>();

  async initialize(httpServer: HttpServer) {
    const allowedOrigins = (env.corsOrigins.join(',') || process.env.FRONTEND_URL || '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);

    this.io = new Server(httpServer, {
      cors: {
        origin: allowedOrigins.length > 0 ? allowedOrigins : true,
        credentials: true,
      },
      path: '/ws',
    });

    this.io.use(async (socket: any, next) => {
      try {
        const token = socket.handshake.auth.token || socket.handshake.query.token;
        if (!token) return next(new Error('Authentication token required'));

        const decoded = await verifyToken(token);
        if (!decoded) return next(new Error('Invalid or inactive authentication token'));
        socket.userId = decoded.id;
        socket.email = decoded.email;

        next();
      } catch (error: any) {
        logger.error('WebSocket authentication failed:', error.message);
        next(new Error('Invalid authentication token'));
      }
    });

    this.io.on('connection', (socket: any) => {
      logger.info(`✓ WebSocket client connected: ${socket.userId}`);

      if (!this.userSockets.has(socket.userId)) {
        this.userSockets.set(socket.userId, new Set());
      }
      this.userSockets.get(socket.userId)!.add(socket.id);

      socket.join(`user:${socket.userId}`);

      socket.on('disconnect', () => {
        const userSocketSet = this.userSockets.get(socket.userId);
        if (userSocketSet) {
          userSocketSet.delete(socket.id);
          if (userSocketSet.size === 0) {
            this.userSockets.delete(socket.userId);
          }
        }
      });

      socket.emit('connected', {
        message: 'Connected to submission updates',
        userId: socket.userId,
      });
    });

    const kafkaEnabled = env.kafkaEnabled;
    if (kafkaEnabled) {
      try {
        await this.startKafkaConsumer();
      } catch (error: any) {
        logger.warn('⚠ Kafka consumer unavailable, realtime push disabled:', error.message);
      }
    } else {
      logger.info('ℹ Kafka disabled - websocket connected clients will not receive push events');
    }

    logger.info('✓ WebSocket server initialized');
  }

  private async startKafkaConsumer() {
    const consumer = kafkaService.createConsumer('websocket-consumers');
    await consumer.connect();
    await consumer.subscribe({ topics: [KAFKA_TOPICS.SUBMISSION_CREATED, KAFKA_TOPICS.SUBMISSION_FINISHED] });

    await consumer.run({
      eachMessage: async ({ topic, partition, message }) => {
        if (!message.value) return;
        const payload = JSON.parse(message.value.toString());

        try {
          if (topic === KAFKA_TOPICS.SUBMISSION_CREATED) {
            this.pushToUser(payload.userId, 'submission_update', { type: 'CREATED', data: payload });
          } else if (topic === KAFKA_TOPICS.SUBMISSION_FINISHED) {
            this.pushToUser(payload.userId, 'submission_update', { type: 'FINISHED', data: payload });
          }
        } catch (error: any) {
          logger.error('Failed to process Kafka message:', error.message);
        }
      },
    });

    logger.info('✓ Kafka consumer for WebSocket started');
  }

  pushToUser(userId: string, event: string, data: any) {
    if (this.io) {
      this.io.to(`user:${userId}`).emit(event, data);
    }
  }

  pushToAll(event: string, data: any) {
    if (this.io) {
      this.io.emit(event, data);
    }
  }
}

export const webSocketService = new WebSocketService();
