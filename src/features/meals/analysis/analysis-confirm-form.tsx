import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/button';
import { Field } from '@/components/fields';
import { Alert, Notice } from '@/components/page';
import { formatNumber } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { parseGrams, parseKcal } from '../meal-recorder';
import type { ConfirmBody, MealAnalysis } from './analysis-api';

const t = messages.mealAnalysis;
const e = messages.meals.errors;

type Values = { kcal: string; protein: string; carbs: string; fat: string };
type Errors = Partial<Record<keyof Values, true>>;

const text = (n: number | null) => (n === null ? '' : String(n).replace('.', ','));

/** Os quatro valores são obrigatórios na rota 87: kcal inteiro de 0 a 10000; gramas de 0 a 1000, com até uma casa. */
export function parseConfirm(v: Values): { ok: true; body: ConfirmBody } | { ok: false; errors: Errors } {
  const kcal = parseKcal(v.kcal);
  const proteinG = parseGrams(v.protein);
  const carbsG = parseGrams(v.carbs);
  const fatG = parseGrams(v.fat);
  const errors: Errors = {
    ...(kcal === null ? { kcal: true } : {}), ...(proteinG === null ? { protein: true } : {}),
    ...(carbsG === null ? { carbs: true } : {}), ...(fatG === null ? { fat: true } : {}),
  };
  if (kcal === null || proteinG === null || carbsG === null || fatG === null) return { ok: false, errors };
  return { ok: true, body: { kcal, proteinG, carbsG, fatG } };
}

interface Props {
  analysis: MealAnalysis;
  /** A refeição tem alteração na fila: a rota 87 sobe a `rev` no servidor, então a confirmação espera o envio. */
  blocked: boolean;
  busy: boolean;
  failure: string | null;
  onConfirm: (body: ConfirmBody) => void;
}

/**
 * Estimativa pronta: alimentos, calorias, macronutrientes, margem e o aviso de estimativa.
 * Os valores são editáveis; só "Confirmar" os grava na refeição.
 */
export function AnalysisConfirmForm({ analysis, blocked, busy, failure, onConfirm }: Props) {
  const [values, setValues] = useState<Values>(() => ({
    kcal: text(analysis.kcalEst), protein: text(analysis.proteinEst), carbs: text(analysis.carbsEst), fat: text(analysis.fatEst),
  }));
  const [errors, setErrors] = useState<Errors>({});
  const set = (key: keyof Values) => (value: string) => setValues((v) => ({ ...v, [key]: value }));
  const g = (n: number | null) => formatNumber(n ?? 0);

  function submit() {
    const parsed = parseConfirm(values);
    setErrors(parsed.ok ? {} : parsed.errors);
    if (parsed.ok) onConfirm(parsed.body);
  }

  return (
    <View style={styles.box}>
      <Text role="heading" style={styles.title}>{t.readyTitle}</Text>
      {(analysis.foods ?? []).map((food, i) => (
        <Text key={`${i}-${food.name}`} style={styles.text}>{t.food(food.name, food.portion, food.kcal)}</Text>
      ))}
      <Text testID="meal-analysis-totals" style={styles.text}>
        {t.totals(analysis.kcalEst ?? 0, g(analysis.proteinEst), g(analysis.carbsEst), g(analysis.fatEst))}
      </Text>
      {analysis.marginPct !== null ? <Text style={styles.text}>{t.margin(analysis.marginPct)}</Text> : null}
      <Text style={styles.warning}>{t.disclaimer}</Text>
      <Field label={t.fields.kcal} value={values.kcal} onChangeText={set('kcal')} keyboardType="number-pad" maxLength={6} error={errors.kcal ? e.kcal : null} />
      <Field label={t.fields.protein} value={values.protein} onChangeText={set('protein')} keyboardType="decimal-pad" maxLength={6} error={errors.protein ? e.grams : null} />
      <Field label={t.fields.carbs} value={values.carbs} onChangeText={set('carbs')} keyboardType="decimal-pad" maxLength={6} error={errors.carbs ? e.grams : null} />
      <Field label={t.fields.fat} value={values.fat} onChangeText={set('fat')} keyboardType="decimal-pad" maxLength={6} error={errors.fat ? e.grams : null} />
      {blocked ? <Notice>{t.waitSync}</Notice> : null}
      <Alert>{failure}</Alert>
      <Button label={t.confirm} busy={busy} busyLabel={t.confirming} disabled={blocked} onPress={submit} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8 },
  title: { fontSize: 15, fontFamily: theme.font.semi, color: theme.text },
  text: { fontFamily: theme.font.body, fontSize: 15, lineHeight: 22, color: theme.text },
  warning: { fontSize: 16, lineHeight: 24, fontFamily: theme.font.semi, color: theme.text },
});
