# 프로틴레이더 아이폰 앱

웹 프로틴레이더(https://0101-commits.github.io/calorie/)의 자료를 읽는 아이폰 앱입니다. 로그인은 없습니다.

## 처음 한 번 (맥에서)

1. App Store 에서 Xcode 를 설치하고 한 번 엽니다.
2. 터미널에서 `cd ios` 뒤 `./setup.sh` 를 실행합니다. Xcode 가 열립니다.

## 시뮬레이터로 실행

Xcode 위쪽에서 iPhone 시뮬레이터를 고르고 ▶ 를 누릅니다.

## 폰에 설치

1. Xcode 설정 > Accounts 에 Apple ID 를 추가합니다.
2. Signing & Capabilities 에서 팀을 고릅니다.
3. 아이폰에서 개발자 모드를 켭니다(설정 > 개인정보 보호 및 보안).
4. 폰을 케이블로 잇고 ▶ 를 누릅니다.
5. 처음에는 폰의 설정 > 일반 > VPN 및 기기 관리에서 개발자를 신뢰합니다.

고른 팀 번호는 `Config/Local.xcconfig` 의 `DEVELOPMENT_TEAM` 에 적어 두면 다시 만들어도 남습니다.

무료 Apple ID 는 7일마다 다시 설치해야 하고, 폰에 앱 3개까지만 되고, 앱 알림은 안 됩니다.
