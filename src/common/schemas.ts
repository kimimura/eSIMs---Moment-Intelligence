import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';

export const decimalString = (maxDecimals: number, { allowZero = false } = {}) =>
  z
    .string()
    .regex(new RegExp(`^\\d+(\\.\\d{1,${maxDecimals}})?$`), `must be a decimal string with up to ${maxDecimals} decimals`)
    .refine((value) => allowZero || new Prisma.Decimal(value).gt(0), 'must be greater than 0');
