// "<id da equipe>.<segredo>". A API confere o resto.
const CODE = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\\.[\\w-]{40,64}(?![\\w-])';
const BARE = new RegExp(`^${CODE}$`, 'i');

function parse(text: string, link: RegExp): string | null {
  const bare = text.trim().replace(/[.,;]+$/, ''); // a frase do e-mail termina em ponto
  return BARE.test(bare) ? bare : (link.exec(text)?.[1] ?? null);
}

/** Aceita o link inteiro `.../invite/<código>` ou o código puro. Devolve o código, ou `null`. */
export const parseInvite = (text: string) => parse(text, new RegExp(`/invite/(${CODE})`, 'i'));

/** Aceita o link inteiro `.../reset?token=<código>` ou o código puro. Devolve o código, ou `null`. */
export const parseReset = (text: string) => parse(text, new RegExp(`/reset\\?token=(${CODE})`, 'i'));
