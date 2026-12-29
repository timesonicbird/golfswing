# 스윙 비교 (golfswing)

골프 스윙 영상 두 개를 사람 중심으로 자동 확대하고, 임팩트에 맞춰 동시 재생하며 비교하는 웹앱입니다.

- 영상은 브라우저 안에서만 분석·재생합니다(MediaPipe Pose Landmarker, 기기 밖으로 보내지 않음).
- 빌드 없이 정적 파일만 사용합니다. `index.html`을 웹서버로 열면 됩니다.
- 저장소 설정 SQL: `supabase/schema.sql`
