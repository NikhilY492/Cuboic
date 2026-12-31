import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { AdminService } from '../../admin/admin.service';

const SECRET_KEY = /pass|token|secret|api_?key|authorization/i;

/** Copy of a request body that is safe to store: secrets are masked at any depth. */
function redact(value: any): any {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => [
      key,
      SECRET_KEY.test(key) ? '[redacted]' : redact(v),
    ]),
  );
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly adminService: AdminService) {}

  async catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const request = ctx.getRequest();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const exceptionResponse =
      exception instanceof HttpException
        ? exception.getResponse()
        : 'Internal server error';

    // Only log CRITICAL alerts for non-HttpExceptions or 500 errors
    if (status >= 500 || !(exception instanceof HttpException)) {
      try {
        await this.adminService.createAlert({
          severity: 'CRITICAL',
          source: 'GlobalExceptionFilter',
          message:
            typeof exceptionResponse === 'string'
              ? exceptionResponse
              : (exceptionResponse as any).message || 'Unhandled Exception',
          details: {
            path: request.url,
            method: request.method,
            body: redact(request.body),
            stack: exception instanceof Error ? exception.stack : null,
            exception: exception,
          },
          restaurantId: request.user?.restaurantId || null,
        });
      } catch (err) {
        console.error('Failed to log system alert:', err);
      }
    }

    const responseBody = {
      // Keep machine-readable details such as STALE_VERSION's currentVersion
      ...(typeof exceptionResponse === 'object' ? exceptionResponse : {}),
      statusCode: status,
      message:
        typeof exceptionResponse === 'object'
          ? (exceptionResponse as any).message || 'Internal server error'
          : exceptionResponse,
      timestamp: new Date().toISOString(),
      path: request.url,
    };

    response.status(status).json(responseBody);
  }
}
