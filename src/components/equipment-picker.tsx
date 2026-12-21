import type { components } from '@/api/schema';
import { messages } from '@/core/i18n/messages.pt-BR';
import { Checkbox } from './fields';
import { Paragraph, Section } from './page';

interface EquipmentPickerProps {
  options: components['schemas']['CatalogCodeName'][];
  /** null indica que o aluno ainda não respondeu. Uma lista vazia indica só peso do corpo. */
  selected: string[] | null;
  onChange: (codes: string[]) => void;
  busy: boolean;
}

export function EquipmentPicker({ options, selected, onChange, busy }: EquipmentPickerProps) {
  const m = messages.equipment;
  const codes = selected ?? [];
  return (
    <Section title={m.title}>
      <Paragraph>{m.help}</Paragraph>
      <Checkbox label={m.none} text={m.none} checked={selected?.length === 0} disabled={busy} onToggle={() => onChange([])} />
      {options.map(({ code, namePt }) => {
        const checked = codes.includes(code);
        return (
          <Checkbox
            key={code} label={namePt} text={namePt} checked={checked} disabled={busy}
            onToggle={() => onChange(checked ? codes.filter((item) => item !== code) : [...codes, code])}
          />
        );
      })}
    </Section>
  );
}
