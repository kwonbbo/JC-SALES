import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

export type StageKind = 'open' | 'won' | 'hold' | 'lost';
export type Stage = { name: string; kind: StageKind; short?: string };
// 앱 설정의 기본값과 같음 (설정 › 단계에서 바꾸면 settings 표의 STAGE_CFG로 들어옴)
export const DEFAULT_STAGES: Stage[] = [
  { name: '리드', kind: 'open' }, { name: '제안/견적', kind: 'open', short: '견적' }, { name: '데모', kind: 'open' },
  { name: '설명회', kind: 'open' }, { name: '협상', kind: 'open' }, { name: '계약진행', kind: 'open', short: '계약중' },
  { name: '계약완료', kind: 'won', short: '완료' }, { name: '보류', kind: 'hold' }, { name: '드랍', kind: 'lost' },
];

export function useStages() {
  return useQuery({
    queryKey: ['settings', 'STAGE_CFG'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Stage[]> => {
      const { data } = await supabase.from('settings').select('value').eq('key', 'STAGE_CFG').maybeSingle();
      const v = data?.value;
      return Array.isArray(v) && v.length ? (v as Stage[]) : DEFAULT_STAGES;
    },
  });
}

// 배지 색: 진행 중은 단계가 깊을수록 노랑→파랑→보라, 성공 초록, 보류·드랍 회색 (빨강은 급한 것에만)
export type BadgeTone = 'gray' | 'yellow' | 'blue' | 'purple' | 'green' | 'red';
export function stageTone(stages: Stage[], name: string): BadgeTone {
  const s = stages.find(x => x.name === name);
  if (!s) return 'gray';
  if (s.kind === 'won') return 'green';
  if (s.kind !== 'open') return 'gray';
  const open = stages.filter(x => x.kind === 'open'), i = open.indexOf(s);
  return i <= 0 ? 'gray' : (['gray', 'yellow', 'blue', 'purple'] as BadgeTone[])[Math.min(i, 3)];
}
// 여러 품목 중 대표 단계: 진행 중(깊은 순) > 성공 > 보류 > 드랍
export function stageRank(stages: Stage[], name: string) {
  const s = stages.find(x => x.name === name); if (!s) return 0;
  const open = stages.filter(x => x.kind === 'open');
  return s.kind === 'open' ? 100 + open.indexOf(s) : s.kind === 'won' ? 50 : s.kind === 'hold' ? 20 : 10;
}
