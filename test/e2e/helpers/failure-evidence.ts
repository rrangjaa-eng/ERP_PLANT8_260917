// 실패 증거는 공개 저장소의 CI 로그에 남는다 — URL에서 값(쿼리 · 해시 · 공개 링크 토큰)을 버린다.
export function sanitizeUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "(invalid)";
  }
  // data: 같은 주소는 pathname에 내용이 그대로 실린다.
  if (url.protocol !== "http:" && url.protocol !== "https:") return "(invalid)";

  const segments = url.pathname.split("/");
  // API 주소는 첫 칸 뒤에 재설정 토큰 · 저장 파일 이름이 실린다.
  const path =
    segments[1] === "api" && segments.length > 3
      ? `/api/${segments[2]}/:rest`
      : segments.map((segment, i) => (segments[i - 1] === "c" && segment ? ":token" : segment)).join("/");
  const keys = [...new Set(url.searchParams.keys())].map(encodeURIComponent);
  return keys.length ? `${path}?${keys.join("&")}` : path;
}
