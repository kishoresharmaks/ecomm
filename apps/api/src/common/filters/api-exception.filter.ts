import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { apiLogger } from "../observability/api-logger";

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    // 1. Standard NestJS HttpExceptions (BadRequestException, NotFoundException, etc.)
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      return response.status(status).json(
        typeof exceptionResponse === "object" && exceptionResponse !== null
          ? exceptionResponse
          : {
              statusCode: status,
              message: exceptionResponse,
              error: exception.name.replace(/Exception$/, ""),
            },
      );
    }

    const err = exception as {
      code?: string;
      status?: number;
      name?: string;
      message?: string;
      type?: string;
    };

    // 2. Malformed JSON body parser syntax errors
    if (err?.name === "SyntaxError" || err?.type === "entity.parse.failed") {
      return response.status(HttpStatus.BAD_REQUEST).json({
        statusCode: HttpStatus.BAD_REQUEST,
        message: "Malformed JSON payload in request body.",
        error: "Bad Request",
      });
    }

    // 3. PostgreSQL syntax, type-cast, or numeric overflow errors
    // 22P02: invalid input syntax for type uuid/integer (e.g. malformed cursor)
    // 22003: numeric value out of range (e.g. integer overflow)
    // 42601: syntax error in tsquery or dynamic SQL
    if (err?.code === "22P02" || err?.code === "22003" || err?.code === "42601") {
      apiLogger.warn(
        { err, path: request.url, method: request.method },
        "Client triggered PostgreSQL parameter syntax or range error; mapped to 400 Bad Request.",
      );

      return response.status(HttpStatus.BAD_REQUEST).json({
        statusCode: HttpStatus.BAD_REQUEST,
        message: "Request contains malformed syntax, cursor, or out-of-range numeric parameters.",
        error: "Bad Request",
      });
    }

    // 4. Prisma known request errors
    if (err?.code === "P2025") {
      return response.status(HttpStatus.NOT_FOUND).json({
        statusCode: HttpStatus.NOT_FOUND,
        message: "The requested resource could not be found.",
        error: "Not Found",
      });
    }

    // 5. Uncaught unexpected internal server errors
    apiLogger.error(
      { err: exception, path: request.url, method: request.method },
      "Unhandled server exception intercepted by ApiExceptionFilter.",
    );

    return response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: "An internal server error occurred.",
      error: "Internal Server Error",
    });
  }
}
