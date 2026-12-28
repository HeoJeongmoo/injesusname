# INJESUSNAME 쇼핑몰 — 구글 클라우드 서버에 올리기 (시연용)

에덴 쇼핑몰이 올라가 있는 서버(또는 아무 도커 서버)에 INJESUSNAME 을 **같이 얹는** 방법이에요. INJESUSNAME 은 `8082` 번 포트를 쓰고(에덴은 8081), 서로의 DB·사진을 건드리지 않아요.
처음엔 도메인·HTTPS 없이 `http://서버IP:8082` 로 열어요. (**시연용이에요 — 가짜 결제**, 진짜 비밀번호는 넣지 마세요.)

## 1. 파일 올리고 풀기
1. 구글 클라우드 콘솔 → **Compute Engine → VM 인스턴스** → 성경 앱이 있는 서버의 **SSH** 버튼 (브라우저 창이 열려요).
2. 창에 아래를 붙여 넣어요. (깃허브에서 바로 받아요. 이미 받아 둔 서버라면 `cd ~/injesusname && git pull` 만)
```bash
git clone https://github.com/HeoJeongmoo/injesusname.git ~/injesusname
cd ~/injesusname && chmod +x deploy/*.sh
```

## 2. 켜기
(INJESUSNAME 전용 서버라면 `./deploy/up.sh` 앞에 `IJN_WEB_PORT=80 ` 을 붙이면 `http://서버IP` 로 바로 열려요. 이 경우 3번의 방화벽은 'HTTP 트래픽 허용'만 켜면 돼요.)
```bash
./deploy/setup-server.sh     # 작은 서버(램 1GB)면 swap 2GB 를 만들어 줘요. 이미 충분하면 건너뛰어요.
./deploy/up.sh               # .env 를 알아서 만들고 빌드·실행. 처음엔 5~10분 걸릴 수 있어요.
```
끝에 `✅ 서버 안에서는 잘 열려요: http://…:8082` 가 나오면 서버 쪽은 성공이에요.
- 비밀번호·키는 서버가 무작위로 만들어 `.env` 에만 저장해요. 채팅이나 메신저로 보내지 마세요.
- 8082 를 다른 프로그램이 쓰고 있다고 나오면 `.env` 의 `WEB_PORT` 만 8083 등으로 바꾸고 `./deploy/up.sh` 를 다시 실행하세요.

## 3. 바깥에서 열리게 방화벽 열기 (한 번만)
콘솔 오른쪽 위 **Cloud Shell**(터미널 아이콘)에서, `서버이름`과 `영역`을 VM 인스턴스 목록에 적힌 값으로 바꿔 실행해요.
```bash
gcloud compute firewall-rules create ijn-web --allow=tcp:8082 --target-tags=ijn-web
gcloud compute instances add-tags 서버이름 --zone=영역 --tags=ijn-web
```
이제 내 컴퓨터 브라우저에서 `http://서버IP:8082` 를 열어 보세요. (서버IP = VM 인스턴스 목록의 '외부 IP')
이 주소를 아는 사람은 누구나 들어올 수 있어요. 팀에게만 알려 주세요.

## 4. 관리자 만들기
1. 쇼핑몰에서 **회원가입**을 해요. 아이디는 영문 소문자로 시작, 영문·숫자 4~20자.
2. 서버 SSH 창에서:
```bash
cd ~/injesusname && ./deploy/make-admin.sh 방금가입한아이디
```
3. 쇼핑몰에서 로그아웃 후 다시 로그인 → 주소 끝에 `/admin` → **설정**에서 사업자 정보 입력 → **재고**에서 실사 수량 맞추기. (기본 티셔츠 28종은 처음 켤 때 자동으로 들어가 있어요)
   대표 두 분 모두 관리자로 쓰려면 각자 가입한 뒤 `./deploy/make-admin.sh 아이디` 를 한 번씩 실행하세요.

## 5. 알아 둘 것
- **IP 가 바뀔 수 있어요.** 서버를 껐다 켜면 임시 외부 IP 가 바뀌어요. 그땐 `./deploy/up.sh` 를 다시 실행하면 접속 주소를 자동으로 맞춰 줘요. (콘솔 VPC 네트워크 → IP 주소 에서 '고정'으로 바꾸면 안 바뀌어요. 고정 IP는 서버에 붙여 쓰는 동안 임시 IP와 요금이 같고, 안 붙이고 두면 더 비싸요.)
- **가짜 결제예요.** 주문은 되지만 돈은 오가지 않고, 재고는 실제로 줄어요. 팀에게 시연용이라고 알려 주세요. 진짜 결제는 KG이니시스 계약 + 도메인(HTTPS) 이후에 `.env` 를 바꿔서 켜요 (README 3, 6번).
- **HTTP 라서** 로그인 정보가 암호화되지 않고 오가요. 시연용 아이디·비밀번호만 쓰세요.
- 비밀번호 찾기 메일, 구글·카카오 로그인은 키를 넣기 전까지 꺼져 있어요(자체 가입·로그인은 돼요).
- 코드를 고쳤을 때: `git pull` 한 뒤 `./deploy/up.sh`. 데이터(상품·주문·사진)는 그대로 남아요.
- 잠깐 멈추기: `sudo docker compose stop` / 다시 켜기: `sudo docker compose start`
- ⚠ `docker compose down -v` 는 쓰지 마세요. 상품·주문 데이터가 지워져요.
- 백업(가끔): `sudo docker compose exec -T db pg_dump -U ijn ijn > backup-$(date +%F).sql` (상품 사진은 `uploads` 볼륨에 따로 있어요)
- 문제가 생기면: `sudo docker compose logs --tail 80 api`, `sudo docker compose ps`, `free -m` 결과를 보내 주세요. (`.env` 내용은 보내지 마세요)
- 나중에 도메인을 붙일 때: 한 서버에서 80·443 포트는 한 프로그램만 쓸 수 있어요. 에덴·INJESUSNAME·성경 앱이 같은 서버면 Caddy 하나로 도메인별로 나눠 주는 설정이 필요해요. 그때 같이 정리해요.
