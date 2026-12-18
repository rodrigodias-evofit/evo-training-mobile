import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { formatDay } from '@/core/i18n/format';
import { messages } from '@/core/i18n/messages.pt-BR';
import { theme } from '@/core/theme';
import { buildChart } from './chart-geometry';
import type { Metric, Point } from './series';

const t = messages.measurements;
const WIDTH = 320;
const HEIGHT = 160;

/** Rótulo do gráfico para o leitor de tela: "Gráfico de peso: 3 registros, de 01/01/2027 a 15/01/2027". */
export function chartLabel(metric: Metric, points: readonly Point[]): string {
  const first = points[0];
  const last = points[points.length - 1];
  return t.chartLabel(t.metricsLower[metric] ?? metric, points.length, first ? formatDay(first.date) : '', last ? formatDay(last.date) : '');
}

/**
 * Gráfico de linha de uma medida (SVG). O desenho é escondido do leitor de tela; a caixa leva o rótulo, e a lista de valores
 * abaixo dele traz a mesma informação em texto. A caixa ocupa a largura da tela e mantém a proporção 320 x 160.
 */
export function MeasurementChart({ metric, points }: { metric: Metric; points: readonly Point[] }) {
  const { path, dots } = buildChart(points, WIDTH, HEIGHT);
  return (
    <View role="img" accessibilityLabel={chartLabel(metric, points)} testID="measurement-chart" style={styles.box}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {[24, 52, 80, 108, 136].map((y) => (
          <Path key={y} d={`M 24 ${y} L 296 ${y}`} stroke={theme.line} strokeWidth={1} strokeDasharray="4 4" />
        ))}
        <Path d={path} stroke={theme.text} strokeWidth={2} fill="none" />
        {dots.map((dot, index) => {
          const last = index === dots.length - 1;
          return <Circle key={`${dot.label}-${dot.x}`} cx={dot.x} cy={dot.y} r={last ? 6 : 4}
            fill={last ? theme.yellow : theme.text} stroke={theme.text} strokeWidth={last ? 2 : 0} />;
        })}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({ box: { width: '100%', maxWidth: 640, aspectRatio: WIDTH / HEIGHT } });
