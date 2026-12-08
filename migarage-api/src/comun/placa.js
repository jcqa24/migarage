export const normalizarPlaca = (p) => String(p ?? '').toUpperCase().replace(/[\s-]/g, '');
