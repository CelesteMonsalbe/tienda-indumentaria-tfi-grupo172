import { z } from 'zod';

export const loginSchema = z.object({ email: z.string().trim().toLowerCase().email().max(150), password: z.string().min(1).max(512) }).strict();
export const passwordSchema = z.object({ currentPassword: z.string().min(1).max(512), newPassword: z.string().min(1).max(512) }).strict();
