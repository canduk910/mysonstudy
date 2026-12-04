/**
 * 엄마의 생활영어 주간 테스트 `/mom/test/[week]` — 서버 컴포넌트(설계 §5).
 * ⚠️ `force-dynamic` 필수 — 빠지면 빌드 때 빈 DB로 정적 고정된다.
 *
 * - 주 번호: 실제 주 1~52, 자동 감속 가상 복습 주 101~152(isMomTestWeek). 그 밖은 404.
 * - 그 주에 끝낸 테스트가 있으면 → 결과 화면(가장 늦게 끝낸 것).
 * - 없고 오늘 할 일(momToday)이 바로 이 주의 테스트면 → 테스트(문항 = momPickTestItems — 결정적, 다시 열어도 같은 문항).
 * - 둘 다 아니면 → 아직 열리지 않은 테스트 안내 + 홈으로(가상 주도 404가 아니다).
 * 화면 글자: 복습 주(실제 8·16… 또는 가상 10x주)는 "복습 주 테스트", 그 밖은 "N주차 테스트" — "107주차"라고 쓰지 않는다.
 * 몸통은 MomTestBody — 사람 경로(`/{사람}/mom/test/[week]`, SPEC §29-8 5)와 같다(그 사람 기록만).
 * 교재 문장은 화면 코드에 없다 — 모두 가져온 파일(스토어)에서 온다.
 */
import { MomTestBody } from "@/components/area-pages/mom-pages";
import { ownerView } from "@/lib/person-scope";

export const dynamic = "force-dynamic";

export default async function MomTestPage({ params }: { params: Promise<{ week: string }> }) {
  const { week } = await params;
  return <MomTestBody view={ownerView("mom")} weekRaw={week} />;
}
