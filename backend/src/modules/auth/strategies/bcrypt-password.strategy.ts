import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';

@Injectable()
export class BcryptPasswordStrategy {
  constructor(private readonly config: ConfigService) {}

  hash(password: string): Promise<string> {
    return bcrypt.hash(password, this.config.get<number>('BCRYPT_SALT_ROUNDS', 12));
  }

  compare(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash).catch(() => false);
  }
}