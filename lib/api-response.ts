import { NextResponse } from "next/server";

export interface ApiErrorResponse {
  error: string;
  success: false;
}

export type ApiSuccessResponse<
  T extends Record<string, unknown> = Record<string, never>,
> = T & {
  success: true;
};

export type ApiResponse<
  T extends Record<string, unknown> = Record<string, never>,
> = ApiErrorResponse | ApiSuccessResponse<T>;

export function apiSuccess<T extends Record<string, unknown>>(
  data: T,
  init?: ResponseInit
): NextResponse<ApiSuccessResponse<T>> {
  return NextResponse.json<ApiSuccessResponse<T>>(
    { ...data, success: true },
    init
  );
}

export function apiError(
  error: string,
  status: number,
  init?: Omit<ResponseInit, "status">
): NextResponse<ApiErrorResponse> {
  return NextResponse.json<ApiErrorResponse>(
    { error, success: false },
    { ...init, status }
  );
}
