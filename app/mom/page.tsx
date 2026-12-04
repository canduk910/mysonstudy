/**
 * 엄마의 생활영어 `/mom` — 서버 컴포넌트(설계 §6-2). 오늘의 레슨·진도 지도.
 * ⚠️ `force-dynamic` 필수 — 빠지면 빌드 때 빈 DB로 정적 고정된다(store를 읽는 페이지의 관용구).
 * 교재 문장은 화면 코드에 없다 — 모두 가져온 파일(스토어)에서 온다.
 * 주인(엄마) 옛 경로 — 몸통은 사람 경로(`/{사람}/mom`, SPEC §29-8 5)와 같은 MomHomeBody(진도는 그 사람 기록만).
 */
import { MomHomeBody } from "@/components/area-pages/mom-pages";
import { ownerView } from "@/lib/person-scope";

export const dynamic = "force-dynamic";

export default async function MomPage() {
  return <MomHomeBody view={ownerView("mom")} />;
}
