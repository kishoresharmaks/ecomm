import { describe, expect, it, vi } from "vitest";
import { BadRequestException, HttpStatus } from "@nestjs/common";
import type { ArgumentsHost } from "@nestjs/common";
import { ApiExceptionFilter } from "./api-exception.filter";

describe("ApiExceptionFilter", () => {
  const createMockHost = () => {
    const statusMock = vi.fn().mockReturnThis();
    const jsonMock = vi.fn().mockReturnThis();

    const host = {
      switchToHttp: () => ({
        getResponse: () => ({
          status: statusMock,
          json: jsonMock,
        }),
        getRequest: () => ({
          url: "/api/test",
          method: "GET",
        }),
      }),
    } as unknown as ArgumentsHost;

    return { host, statusMock, jsonMock };
  };

  const filter = new ApiExceptionFilter();

  it("passes standard HttpExceptions through cleanly", () => {
    const { host, statusMock, jsonMock } = createMockHost();
    const exception = new BadRequestException("Query parameter 'q' is required.");

    filter.catch(exception, host);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: HttpStatus.BAD_REQUEST,
        message: "Query parameter 'q' is required.",
      }),
    );
  });

  it("translates PostgreSQL syntax/type-cast error 22P02 to HTTP 400", () => {
    const { host, statusMock, jsonMock } = createMockHost();
    const pgError = {
      code: "22P02",
      message: 'invalid input syntax for type uuid: "malformed-cursor-id"',
    };

    filter.catch(pgError, host);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(jsonMock).toHaveBeenCalledWith({
      statusCode: HttpStatus.BAD_REQUEST,
      message: "Request contains malformed syntax, cursor, or out-of-range numeric parameters.",
      error: "Bad Request",
    });
  });

  it("translates PostgreSQL numeric overflow 22003 to HTTP 400", () => {
    const { host, statusMock, jsonMock } = createMockHost();
    const pgError = {
      code: "22003",
      message: "integer out of range",
    };

    filter.catch(pgError, host);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(jsonMock).toHaveBeenCalledWith({
      statusCode: HttpStatus.BAD_REQUEST,
      message: "Request contains malformed syntax, cursor, or out-of-range numeric parameters.",
      error: "Bad Request",
    });
  });

  it("translates body parser SyntaxError (malformed JSON) to HTTP 400", () => {
    const { host, statusMock, jsonMock } = createMockHost();
    const syntaxError = new SyntaxError("Unexpected token in JSON at position 10");

    filter.catch(syntaxError, host);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(jsonMock).toHaveBeenCalledWith({
      statusCode: HttpStatus.BAD_REQUEST,
      message: "Malformed JSON payload in request body.",
      error: "Bad Request",
    });
  });

  it("translates Prisma P2025 (not found) to HTTP 404", () => {
    const { host, statusMock, jsonMock } = createMockHost();
    const prismaError = {
      code: "P2025",
      message: "Record to update not found.",
    };

    filter.catch(prismaError, host);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(jsonMock).toHaveBeenCalledWith({
      statusCode: HttpStatus.NOT_FOUND,
      message: "The requested resource could not be found.",
      error: "Not Found",
    });
  });

  it("returns generic HTTP 500 without leaking stack traces for unexpected errors", () => {
    const { host, statusMock, jsonMock } = createMockHost();
    const unknownError = new Error("Disk full or unhandled exception");

    filter.catch(unknownError, host);

    expect(statusMock).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(jsonMock).toHaveBeenCalledWith({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: "An internal server error occurred.",
      error: "Internal Server Error",
    });
  });
});
