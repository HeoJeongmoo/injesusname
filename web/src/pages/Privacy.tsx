import { Building2, Clock, Globe, Mail, Target, UserRound } from 'lucide-react'
import LegalPage from '../components/LegalPage'
import { useBusiness } from '../context/AuthContext'

export default function Privacy() {
  const BUSINESS = useBusiness()
  return (
    <LegalPage title="개인정보처리방침" updated="2026. 12. 25" intro={<Summary />}>
      <p>
        {BUSINESS.companyName}(이하 “회사”)는 「개인정보 보호법」에 따라 이용자의 개인정보를 보호하고 관련 고충을 원활하게 처리하기 위하여 다음과 같이
        개인정보처리방침을 수립·공개합니다.
      </p>

      <h2>1. 처리하는 개인정보 항목과 목적</h2>
      <table>
        <thead>
          <tr><th>구분</th><th>항목</th><th>목적</th></tr>
        </thead>
        <tbody>
          <tr><td>아이디 회원가입</td><td>아이디, 이름, 이메일, 비밀번호(복원할 수 없게 암호화 저장)</td><td>회원 식별, 로그인, 비밀번호 재설정 메일</td></tr>
          <tr><td>카카오 간편가입</td><td>카카오 회원번호, 닉네임, 이메일(동의 시)</td><td>회원 식별, 로그인</td></tr>
          <tr><td>구글 간편가입</td><td>구글 회원번호, 이름, 이메일</td><td>회원 식별, 로그인</td></tr>
          <tr><td>마이페이지(선택)</td><td>연락처</td><td>주문서 자동 입력</td></tr>
          <tr><td>후기·1:1 문의</td><td>작성 내용, 후기 사진, 구매 사이즈</td><td>후기 게시(이름 일부 가림), 문의 답변</td></tr>
          <tr><td>주문·배송</td><td>수령인 이름, 연락처, 배송지 주소, 배송 메모, 주문 내역</td><td>상품 배송, 교환·반품·환불 처리</td></tr>
          <tr><td>결제</td><td>결제 승인 번호, 결제 수단 종류, 결제 금액</td><td>대금 결제, 환불 (카드번호 등 결제 정보는 결제대행사가 처리하며 회사는 저장하지 않음)</td></tr>
          <tr><td>드롭 알림 신청</td><td>이메일</td><td>발매·이벤트 소식 발송 (마케팅, 동의한 경우에 한함)</td></tr>
          <tr><td>자동 수집</td><td>접속 기록·IP, 로그인 유지 쿠키, 브라우저 저장소(장바구니)</td><td>서비스 제공, 부정 이용 방지</td></tr>
        </tbody>
      </table>

      <h2>2. 보유 및 이용 기간</h2>
      <p>회원 탈퇴 또는 처리 목적 달성 시 지체 없이 파기합니다. 다만 관련 법령에 따라 아래 정보는 정해진 기간 동안 보관합니다.</p>
      <ul>
        <li>계약 또는 청약철회 등에 관한 기록, 대금결제 및 재화 등의 공급에 관한 기록: 5년 (전자상거래법)</li>
        <li>소비자의 불만 또는 분쟁처리에 관한 기록: 3년 (전자상거래법)</li>
        <li>표시·광고에 관한 기록: 6개월 (전자상거래법)</li>
        <li>웹사이트 방문 기록: 3개월 (통신비밀보호법)</li>
      </ul>

      <h2>3. 개인정보의 제3자 제공</h2>
      <p>회사는 이용자의 동의 또는 법령에 근거한 경우를 제외하고 개인정보를 제3자에게 제공하지 않습니다.</p>

      <h2>4. 처리 위탁</h2>
      <table>
        <thead>
          <tr><th>수탁자</th><th>위탁 업무</th></tr>
        </thead>
        <tbody>
          <tr><td>(주)케이지이니시스</td><td>결제 처리 및 결제 대금 정산</td></tr>
          <tr><td>{'[택배사명]'}</td><td>상품 배송</td></tr>
          <tr><td>Google LLC (Google Cloud)</td><td>웹사이트·데이터베이스 서버 운영(호스팅)</td></tr>
          <tr><td>{'[메일 발송 서비스]'}</td><td>비밀번호 재설정·알림 메일 발송</td></tr>
        </tbody>
      </table>

      <h2>5. 개인정보의 국외 이전</h2>
      <table>
        <thead>
          <tr><th>이전받는 자</th><th>국가</th><th>항목</th><th>목적·보유기간</th></tr>
        </thead>
        <tbody>
          <tr><td>Google LLC</td><td>미국 (서버 위치: {'[서버 리전]'})</td><td>제1항의 회원·주문 정보, 접속 기록</td><td>서버 운영(호스팅) / 회원 탈퇴 또는 위탁 계약 종료 시까지</td></tr>
        </tbody>
      </table>
      <p>이용자는 국외 이전을 거부할 수 있으나, 이 경우 회원가입 및 주문 서비스를 이용할 수 없습니다.</p>

      <h2>6. 파기 절차 및 방법</h2>
      <p>보유 기간이 지난 개인정보는 지체 없이 파기하며, 전자적 파일은 복구할 수 없는 방법으로 삭제합니다.</p>

      <h2>7. 이용자의 권리</h2>
      <p>이용자는 언제든지 자신의 개인정보 열람·정정·삭제·처리정지를 요구할 수 있으며, 회사는 지체 없이 조치합니다. 요청: {BUSINESS.email}</p>

      <h2>8. 안전성 확보 조치</h2>
      <p>비밀번호 암호화 저장, 전송 구간 암호화(HTTPS), 데이터베이스 접근 권한 제한(행 단위 보안 정책) 등의 조치를 취하고 있습니다.</p>

      <h2>9. 개인정보 보호책임자</h2>
      <p>
        성명: {BUSINESS.privacyOfficer} · 연락처: {BUSINESS.email}
        <br />
        개인정보 침해 신고: 개인정보침해신고센터(privacy.kisa.or.kr / 118), 개인정보분쟁조정위원회(kopico.go.kr / 1833-6972)
      </p>

      <p className="note">이 개인정보처리방침은 2026년 12월 25일부터 적용됩니다.</p>
    </LegalPage>
  )
}

/** 한눈에 보는 개인정보 처리 요약 (개인정보보호위원회 권고 '라벨링' 형식) */
function Summary() {
  const BUSINESS = useBusiness()
  const items = [
    { icon: UserRound, label: '수집 항목', text: '이름·이메일, 간편로그인 프로필, 배송지·연락처' },
    { icon: Target, label: '이용 목적', text: '회원 관리, 주문·배송, 교환·환불, 알림(동의 시)' },
    { icon: Clock, label: '보유 기간', text: '탈퇴 시 파기 · 거래 기록은 법령에 따라 최대 5년' },
    { icon: Building2, label: '처리 위탁', text: 'KG이니시스, 택배사, Google Cloud' },
    { icon: Globe, label: '국외 이전', text: 'Google Cloud (미국 법인, 서버 호스팅)' },
    { icon: Mail, label: '문의', text: `${BUSINESS.privacyOfficer} · ${BUSINESS.email}` },
  ]
  return (
    <div className="max-w-[1040px]">
      <p className="micro text-ash mb-4">한눈에 보기</p>
      <ul className="grid grid-cols-2 md:grid-cols-3 gap-px bg-line border border-line">
        {items.map(({ icon: Icon, label, text }) => (
          <li key={label} className="bg-ink p-5 flex gap-4">
            <Icon size={20} strokeWidth={1.5} className="text-bone shrink-0 mt-0.5" />
            <div>
              <p className="text-[13px] font-medium text-bone">{label}</p>
              <p className="text-[13px] text-ash mt-1 leading-relaxed">{text}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
