import * as bcrypt from 'bcrypt';
import { PrismaClient, UserRole } from '@prisma/client';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const envFilePath = resolve(__dirname, '..', '..', '.env');
// Docker injects .env values directly, while local seed runs load the project-root file.
if (existsSync(envFilePath)) process.loadEnvFile(envFilePath);
const prisma = new PrismaClient();

async function main(): Promise<void> {
  const ensureOnlyIfMissing = process.argv.includes('--if-missing');
  const name = process.env.SEED_ADMIN_NAME?.trim();
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;

  if (ensureOnlyIfMissing && !email) {
    console.log('Skipping administrator creation because SEED_ADMIN_EMAIL is not configured.');
    return;
  }

  if (!name || !email || !password) {
    throw new Error('Set SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, and SEED_ADMIN_PASSWORD in the project-root .env before seeding.');
  }

  if (ensureOnlyIfMissing) {
    // Container startup must never reset an existing administrator's password or role.
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      console.log(`Administrator already exists; leaving its account unchanged: ${email}`);
      return;
    }
  }

  if (password.length < 12) {
    throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters long.');
  }

  const passwordHash = await bcrypt.hash(password, Number(process.env.BCRYPT_SALT_ROUNDS ?? 12));
  const update = ensureOnlyIfMissing ? {} : { name, passwordHash, role: UserRole.ADMIN };
  await prisma.user.upsert({
    where: { email },
    update,
    create: { name, email, passwordHash, role: UserRole.ADMIN },
  });

  console.log(`${ensureOnlyIfMissing ? 'Ensured' : 'Seeded'} admin account: ${email}`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
