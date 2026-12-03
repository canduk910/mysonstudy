/**
 * lib/en-talk-audio-store.ts — 🗽 매일 영어회화 **원음 기기 보관소**(IndexedDB `eunwoo-en-talk-audio`, 브라우저 전용 — SPEC §28-5).
 *
 * 오늘의 일본어 보관소(lib/ja-audio-store)와 **같은 코드**(createAudioTrackStore — 바이트 저장·꺼낼 때 새 Blob·트랙별 커밋·조용한 실패)를
 * DB 이름만 달리해 쓴다(일본어 원음과 섞이지 않게). 묶음 파서는 lib/ja-audio-pack(`jpack/1`) 재사용. **서버로 보내지 않는다**(fetch 0).
 * 트랙 키 = 일차별 `en-talk-d001`…(lib/en-talk-plan `enTalkTrackKey`).
 * ⚠️ 모듈 최상위에서 indexedDB·window를 읽지 않는다(서버 렌더·eval에서 import만 해도 안전).
 */
import { createAudioTrackStore, requestJaAudioPersist } from "./ja-audio-store";

export const EN_TALK_AUDIO_DB_NAME = "eunwoo-en-talk-audio";

const store = createAudioTrackStore(EN_TALK_AUDIO_DB_NAME);
export const getEnTalkAudioTrack = store.get;
export const listEnTalkAudioKeys = store.listKeys;
export const importEnTalkAudioPack = store.importPack;
/** iOS가 지우지 않게 저장소 유지를 한 번 요청(사이트 단위라 일본어와 같은 함수) */
export const requestEnTalkAudioPersist = requestJaAudioPersist;
