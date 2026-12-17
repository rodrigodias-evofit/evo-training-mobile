import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

/** Sobe cada vez que a pessoa volta para a rota. A tela de baixo continua montada, e o dado dela pode ter mudado na de cima. */
export function useVisit(): number {
  const [visit, setVisit] = useState(0);
  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (!first.current) setVisit((n) => n + 1);
    first.current = false;
  }, []));
  return visit;
}
