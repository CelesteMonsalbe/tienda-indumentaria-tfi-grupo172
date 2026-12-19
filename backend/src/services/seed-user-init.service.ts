import { hashPassword, validateNewPassword } from '../utils/password';

const seedEmails = new Set(['admin@tienda.com', 'vendedora1@tienda.com']);

export interface SeedUserRepository {
  replacePlaceholder(email: string, hash: string): Promise<boolean>;
}

export async function initializeSeedUser(
  repository: SeedUserRepository, inputEmail: string, password: string, confirmation: string,
): Promise<boolean> {
  const email = inputEmail.trim().toLowerCase();
  if (!seedEmails.has(email)) throw new Error('El correo no corresponde a un usuario del seed');
  if (password !== confirmation) throw new Error('Las contraseñas no coinciden');
  validateNewPassword(password);
  const hash = await hashPassword(password);
  return repository.replacePlaceholder(email, hash);
}
