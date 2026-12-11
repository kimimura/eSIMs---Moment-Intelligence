import { timingSafeEqual } from 'node:crypto';
import { type CanActivate, type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

@Injectable()
export class AdminKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const expected = Buffer.from(process.env.ADMIN_API_KEY ?? '');
    const given = Buffer.from(context.switchToHttp().getRequest<Request>().header('x-admin-key') ?? '');
    if (expected.length === 0 || given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new UnauthorizedException('Missing or wrong x-admin-key header');
    }
    return true;
  }
}
