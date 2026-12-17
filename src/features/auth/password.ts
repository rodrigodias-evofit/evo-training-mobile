/** A mesma regra da API (`PASSWORD_WEAK`). */
export const passwordFits = (password: string) => password.length >= 10 && password.length <= 128;
