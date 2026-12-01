# welstory-dashboard-app

WELLSTORY 운영현황 **모바일 배포 전용** 정적 프런트 저장소입니다.

- 개발 저장소(Wells_DashBoard, 비공개)의 Git 이력·백엔드·데이터·문서는 포함하지 않습니다.
- `site/`는 개발 저장소의 빌더가 허용 목록·보안 검사를 통과한 파일만 생성합니다. 직접 수정하지 않습니다.
- 데이터는 로그인(Google 계정) 후 GAS API에서만 조회됩니다. 이 저장소와 Pages 사이트에는 업무 데이터가 없습니다.

## 배포 절차 (운영 승인 후)
1. 개발 저장소에서 생성:
   `node staging/release/publish-app-repo.mjs <이 폴더> --api=<운영 GAS exec URL> --auth=google --client-id=<OAuth 웹 클라이언트 ID>`
2. `site/RELEASE_MANIFEST.txt`의 파일 수·해시를 배포 기록에 남기고 커밋
3. GitHub에 이 저장소를 만들고(Pages 정책·요금제 확인) push
4. Settings → Pages → Source: GitHub Actions, Actions에서 **수동 실행**(workflow_dispatch)

워크플로는 수동 실행만 허용하며 권한은 `contents: read`, `pages: write`, `id-token: write`뿐입니다.
