import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { catchError, tap, throwError } from "rxjs";
import { apiLogger } from "./api-logger";
import { currentRequestContext } from "./request-context";
import { redactSensitive } from "./redaction";

@Injectable()
export class HttpLoggingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const startedAt = Date.now();
    const base = (statusCode = res.statusCode) => ({
      ...currentRequestContext(),
      method: req.method,
      route: req.route?.path ?? req.path,
      statusCode,
      durationMs: Date.now() - startedAt,
    });

    return next.handle().pipe(
      tap(() => apiLogger.info(base(), "http.request.completed")),
      catchError((error: unknown) => {
        const resolvedStatus =
          error instanceof HttpException
            ? error.getStatus()
            : res.statusCode >= 400
              ? res.statusCode
              : 500;
        const payload = {
          ...base(resolvedStatus),
          error: redactSensitive(error),
        };
        if (resolvedStatus >= 500) {
          apiLogger.error(payload, "http.request.failed");
        } else {
          apiLogger.warn(payload, "http.request.rejected");
        }
        return throwError(() => error);
      }),
    );
  }
}
