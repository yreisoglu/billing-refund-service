import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { ApplicationError } from '../errors/applicationError.js';
import type { AccountRepository } from '../repositories/account.repository.js';
import { tokenClaims, type LoginCredentials } from '../schemas/auth.schema.js';

const tokenPolicy = { algorithm: 'HS256', expiresIn: '15m' } as const;

export class AuthService {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly secret: string,
  ) {}

  async login({ email, password }: LoginCredentials) {
    const account = await this.accounts.findCredentialsByEmail(email);
    if (!account) throw new ApplicationError('invalid_credentials');

    const isPasswordValid = await argon2.verify(account.password_hash, password);
    if (!isPasswordValid) throw new ApplicationError('invalid_credentials');

    return jwt.sign({ sub: account.id }, this.secret, tokenPolicy);
  }

  async authenticate(token: string | undefined) {
    if (!token) throw new ApplicationError('invalid_token');
    const accountId = this.verifyToken(token);

    // A demotion must take effect on the next request, even while the JWT is valid.
    const actor = await this.accounts.findAccountById(accountId);
    if (!actor) throw new ApplicationError('invalid_token');
    return actor;
  }

  private verifyToken(token: string) {
    let verified;
    try {
      verified = jwt.verify(token, this.secret, { algorithms: [tokenPolicy.algorithm] });
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) {
        throw new ApplicationError('invalid_token');
      }
      throw error;
    }

    const session = tokenClaims.safeParse(verified);
    if (!session.success) throw new ApplicationError('invalid_token');
    return session.data.sub;
  }
}
