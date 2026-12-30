# 스윙 비교 (golfswing)

골프 스윙 영상 두 개를 사람 중심으로 자동 확대하고, 임팩트에 맞춰 동시 재생하며 비교하는 웹앱입니다.

- 영상은 브라우저 안에서만 분석·재생합니다(MediaPipe Pose Landmarker, 기기 밖으로 보내지 않음).
- 빌드 없이 정적 파일만 사용합니다. `index.html`을 웹서버로 열면 됩니다.
- 저장소 설정 SQL: `supabase/schema.sql`

## 배포할 때

GitHub Pages는 파일을 10분 동안 브라우저에 저장해 둔다(max-age=600). 폰이 예전 파일을 쓰지 않도록 `index.html`·`js/app.js`·`js/pose.js`의 `?v=` 값을 바꾼 뒤 올린다(모든 곳을 같은 값으로).
