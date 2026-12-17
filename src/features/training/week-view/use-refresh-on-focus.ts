import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { useWeek } from './week-provider';

/** Lê a semana de novo cada vez que o aluno abre a rota. É assim que o selo "Hoje" acompanha o dia da API. */
export function useRefreshOnFocus() {
  const { refresh } = useWeek();
  useFocusEffect(useCallback(() => void refresh(), [refresh]));
}
