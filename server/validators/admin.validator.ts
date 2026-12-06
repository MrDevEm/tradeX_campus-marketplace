import { z } from 'zod';

export const createAdminSchema = z.object({
  fullName: z.string().min(2, 'Full name must be at least 2 characters'),
  email: z.string().email('Please enter a valid administrative email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  role: z.enum(['ADMIN', 'SUPERADMIN']).optional(),
});

export const updateCredentialsSchema = z
  .object({
    email: z.string().email('Please enter a valid email address').optional(),
    currentPassword: z.string().optional(),
    newPassword: z.string().min(6, 'New password must be at least 6 characters').optional(),
  })
  .refine((data) => Boolean(data.email || data.newPassword), {
    message: 'At least one field (email or newPassword) must be provided',
  });
