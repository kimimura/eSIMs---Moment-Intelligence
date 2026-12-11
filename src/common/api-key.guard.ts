import { type CanActivate, type ExecutionContext, UnauthorizedException, mixin } from '@nestjs/common';
import type { Request } from 'express';
import { safeEqual } from './safe-equal.js';

const apiKeyGuard = (header: string, envVar: string) =>
  mixin(
    class implements CanActivate {
      canActivate(context: ExecutionContext) {
        if (!safeEqual(context.switchToHttp().getRequest<Request>().header(header), process.env[envVar])) {
          throw new UnauthorizedException(`Missing or wrong ${header} header`);
        }
        return true;
      }
    },
  );

export const AdminKeyGuard = apiKeyGuard('x-admin-key', 'ADMIN_API_KEY');
export const WebsiteKeyGuard = apiKeyGuard('x-website-key', 'WEBSITE_API_KEY');
