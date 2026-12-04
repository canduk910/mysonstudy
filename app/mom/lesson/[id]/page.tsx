/**
 * 엄마의 생활영어 하루 레슨 `/mom/lesson/[id]` — 서버 컴포넌트(설계 §4).
 * ⚠️ `force-dynamic` 필수 — 빠지면 빌드 때 빈 DB로 정적 고정된다.
 * 레슨 찾기·404 규칙은 MomLessonBody(components/area-pages/mom-pages) — 사람 경로(`/{사람}/mom/lesson/[id]`, SPEC §29-8 5)와 같은 몸통.
 * 교재 문장은 화면 코드에 없다 — 모두 가져온 파일(스토어)에서 온다.
 */
import { MomLessonBody } from "@/components/area-pages/mom-pages";
import { ownerView } from "@/lib/person-scope";

export const dynamic = "force-dynamic";

export default async function MomLessonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MomLessonBody view={ownerView("mom")} id={id} />;
}
