import { Role } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        email: string;
        name: string;
        organizationId: string;
        role: Role;
      };
    }
  }
}

export {};
