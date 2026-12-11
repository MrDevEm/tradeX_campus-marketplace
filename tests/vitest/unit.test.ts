import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { escapeHtml } from '../../src/utils/html.ts';
import { hashPassword, verifyPassword, isArgon2Hash } from '../../server/services/password.service.ts';
import { signAccessToken } from '../../server/services/token.service.ts';
import { ENV } from '../../server/config/env.ts';
import {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
} from '../../server/validators/auth.validator.ts';
import {
  createListingSchema,
  updateListingSchema,
  queryListingsSchema,
} from '../../server/validators/marketplace.validator.ts';
import {
  createAdminSchema,
  updateCredentialsSchema,
} from '../../server/validators/admin.validator.ts';
import { formatAuthUser, formatVerificationStatus } from '../../server/controllers/auth.controller.ts';
import { formatListing } from '../../server/controllers/listing.controller.ts';
import { ListingCondition, ListingStatus, ListingType, UserRole, UserStatus } from '@prisma/client';

describe('Unit: HTML Escaping (XSS Prevention)', () => {
  it('escapes all dangerous HTML characters', () => {
    const payload = `<script>alert("xss")</script>'&`;
    expect(escapeHtml(payload)).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&#39;&amp;'
    );
  });

  it('leaves safe plain text unchanged', () => {
    expect(escapeHtml('Calculus 9th Edition - AAU Main Campus')).toBe(
      'Calculus 9th Edition - AAU Main Campus'
    );
  });
});

describe('Unit: Password Service (Argon2id & Legacy Bcrypt)', () => {
  it('hashes passwords with Argon2id and unique salts', async () => {
    const h1 = await hashPassword('CampusPass#2026');
    const h2 = await hashPassword('CampusPass#2026');
    expect(isArgon2Hash(h1)).toBe(true);
    expect(isArgon2Hash(h2)).toBe(true);
    expect(h1).not.toBe(h2);
    expect(await verifyPassword('CampusPass#2026', h1)).toBe(true);
    expect(await verifyPassword('WrongPass#2026', h1)).toBe(false);
  });

  it('supports legacy bcrypt hashes for backward compatibility', async () => {
    const legacyHash = await bcrypt.hash('LegacyPass123!', 10);
    expect(isArgon2Hash(legacyHash)).toBe(false);
    expect(await verifyPassword('LegacyPass123!', legacyHash)).toBe(true);
    expect(await verifyPassword('WrongPass', legacyHash)).toBe(false);
  });

  it('returns false on malformed hashes without throwing', async () => {
    expect(await verifyPassword('anything', 'not-a-valid-hash')).toBe(false);
  });
});

describe('Unit: Token Service', () => {
  it('signs verifiable JWT access tokens with expected claims', () => {
    const token = signAccessToken({
      id: 'user-123',
      email: 'student@aau.edu.et',
      role: 'STUDENT',
      status: 'APPROVED',
    });
    const decoded = jwt.verify(token, ENV.JWT_SECRET) as Record<string, unknown>;
    expect(decoded.userId).toBe('user-123');
    expect(decoded.email).toBe('student@aau.edu.et');
    expect(decoded.role).toBe('STUDENT');
    expect(decoded.exp).toBeDefined();
  });

  it('rejects tampered or invalid-secret JWT access tokens', () => {
    const token = signAccessToken({
      id: 'user-123',
      email: 'student@aau.edu.et',
      role: 'STUDENT',
      status: 'APPROVED',
    });
    expect(() => jwt.verify(token, 'wrong-secret')).toThrow();
    expect(() => jwt.verify(`${token}tamper`, ENV.JWT_SECRET)).toThrow();
  });
});

describe('Unit: Zod Validators (Boundary & Invalid Input Checks)', () => {
  it('rejects invalid registration payloads and accepts valid ones', () => {
    expect(
      registerSchema.safeParse({
        email: 'not-an-email',
        password: '123',
        fullName: '',
      }).success
    ).toBe(false);

    expect(
      registerSchema.safeParse({
        email: 'abebe@aau.edu.et',
        password: 'StrongPassword123!',
        fullName: 'Abebe Bikila',
        studentId: 'UGR/1234/15',
        department: 'Computer Science',
        academicYear: '3rd Year',
      }).success
    ).toBe(true);
  });

  it('enforces 6-digit OTP format on verifyEmailSchema', () => {
    expect(verifyEmailSchema.safeParse({ email: 'a@aau.edu.et', otp: '12345' }).success).toBe(false);
    expect(verifyEmailSchema.safeParse({ email: 'a@aau.edu.et', otp: 'abcdef' }).success).toBe(false);
    expect(verifyEmailSchema.safeParse({ email: 'a@aau.edu.et', otp: '123456' }).success).toBe(true);
  });

  it('rejects negative prices and empty titles on createListingSchema', () => {
    expect(
      createListingSchema.safeParse({
        title: '',
        category: 'Books',
        price: -10,
        description: 'Test',
      }).success
    ).toBe(false);

    expect(
      createListingSchema.safeParse({
        title: 'Linear Algebra Textbook',
        category: 'Books',
        type: 'SELL',
        price: 350,
        condition: 'GOOD',
        campusSpot: 'Main Library Plaza',
        description: 'Clean copy with no highlights.',
      }).success
    ).toBe(true);
  });

  it('rejects empty login credentials and weak admin passwords', () => {
    expect(loginSchema.safeParse({ email: 'bad', password: '' }).success).toBe(false);
    expect(
      createAdminSchema.safeParse({
        email: 'staff@aau.edu.et',
        fullName: 'Staff',
        password: '123',
      }).success
    ).toBe(false);
    expect(updateCredentialsSchema.safeParse({}).success).toBe(false);
    expect(queryListingsSchema.safeParse({ category: 'Books', sort: 'newest' }).success).toBe(true);
    expect(updateListingSchema.safeParse({ price: 500 }).success).toBe(true);
  });
});

describe('Unit: Auth & Listing Formatters', () => {
  it('maps SUPERADMIN role to ADMIN and UserStatus enum to client status', () => {
    const formatted = formatAuthUser({
      id: 'u1',
      email: 'super@aau.edu.et',
      passwordHash: 'hash',
      fullName: 'Super Staff',
      role: UserRole.SUPERADMIN,
      status: UserStatus.PENDING_EMAIL_VERIFICATION,
      emailVerified: false,
      studentIdVerified: false,
      rejectionReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      studentProfile: null,
      verificationRequests: [],
    });

    expect(formatted.role).toBe('ADMIN');
    expect(formatted.status).toBe('PENDING_EMAIL');
    expect(formatted.verified).toBe(false);
  });

  it('formats verification status badge and fee tier accurately', () => {
    const verif = formatVerificationStatus({
      id: 'u2',
      email: 'student@aau.edu.et',
      passwordHash: 'hash',
      fullName: 'Dawit M.',
      role: UserRole.STUDENT,
      status: UserStatus.APPROVED,
      emailVerified: true,
      studentIdVerified: true,
      rejectionReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      studentProfile: null,
      verificationRequests: [],
    });

    expect(verif.badge).toBe('Verified Student');
    expect(verif.feeTier).toBe('0% Student Tier');
    expect(verif.emailConfirmed).toBe(true);
  });

  it('formats free listings as Giveaway and swap listings as Swap', () => {
    const base = {
      id: 'l1',
      sellerId: 'u2',
      title: 'Old Notes',
      category: 'Books',
      type: ListingType.GIVEAWAY,
      price: 0 as unknown as import('@prisma/client/runtime/library').Decimal,
      condition: ListingCondition.GOOD,
      campusSpot: 'Main Library',
      description: 'Free notes',
      images: [],
      status: ListingStatus.ACTIVE,
      viewsCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
      savedBy: [{ id: 's1', userId: 'viewer-1', listingId: 'l1', createdAt: new Date() }],
    };

    const freeItem = formatListing(base, 'viewer-1');
    expect(freeItem.type).toBe('Giveaway');
    expect(freeItem.priceLabel).toBe('Free');
    expect(freeItem.saved).toBe(true);

    const swapItem = formatListing(
      {
        ...base,
        type: ListingType.SWAP,
        price: 500 as unknown as import('@prisma/client/runtime/library').Decimal,
      },
      'other-user'
    );
    expect(swapItem.type).toBe('Swap');
    expect(swapItem.priceLabel).toContain('Swap');
    expect(swapItem.saved).toBe(false);
  });
});
