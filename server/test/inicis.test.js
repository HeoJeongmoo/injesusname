// 이니시스 해시/주소 검증 단위 테스트 (DB·서버 없이 실행 가능)
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SESSION_SECRET = 'test-secret-test-secret';
process.env.INICIS_MODE = 'prod';
process.env.INICIS_MID = 'TESTMID';
process.env.INICIS_SIGNKEY = 'TESTSIGNKEY';
process.env.INICIS_MOBILE_HASHKEY = 'TESTHASHKEY';

const { hashes, checkPcAuthUrl, checkMobileReqUrl, buildPcParams } = await import('../src/inicis.js');

test('signature: 이니시스 매뉴얼의 공개 예시값과 일치', () => {
  // https://manual.inicis.com/pay/ 의 "hash 생성 예시"
  const sig = hashes.signature({ oid: 'INIpayTest_1361252896871', price: '1004', timestamp: '1361252896871' });
  assert.equal(sig, '422a0e78529b419d9412d6e344c6e138584d9174c691da6cd91d4330240b9192');
});

test('PC 요청 파라미터에 필수 항목이 모두 있다', () => {
  const p = buildPcParams({
    order: { order_no: 'EDEN202601010000001234', total: 31200, pay_method: 'card' },
    goodName: '다이노 후리스 집업',
    buyer: { name: '홍길동', phone: '01012345678', email: 'a@b.c' },
    ref: 'x',
  });
  for (const k of ['version', 'gopaymethod', 'mid', 'oid', 'price', 'timestamp', 'use_chkfake', 'signature', 'verification', 'mKey', 'currency', 'goodname', 'buyername', 'buyertel', 'buyeremail', 'returnUrl', 'closeUrl', 'acceptmethod']) {
    assert.ok(p.fields[k], `${k} 누락`);
  }
  assert.equal(p.fields.price, '31200');
  assert.equal(p.fields.mKey, hashes.mKey('TESTSIGNKEY'));
});

test('승인 주소는 이니시스 서버만 허용', () => {
  assert.doesNotThrow(() => checkPcAuthUrl('https://fcstdpay.inicis.com/api/payAuth', 'fc'));
  assert.doesNotThrow(() => checkPcAuthUrl('https://ksstdpay.inicis.com/api/payAuth', 'ks'));
  assert.throws(() => checkPcAuthUrl('https://evil.example/api/payAuth', 'fc'));
  assert.throws(() => checkPcAuthUrl('https://fcstdpay.inicis.com.evil.example/api/payAuth', 'fc'));
  assert.throws(() => checkPcAuthUrl('http://fcstdpay.inicis.com/api/payAuth', 'fc'));
  assert.throws(() => checkPcAuthUrl('https://fcstdpay.inicis.com@evil.example/api/payAuth', 'fc'));
  assert.throws(() => checkPcAuthUrl('https://fcstdpay.inicis.com/api/payAuth', 'ks'), /idc_name/);
  assert.throws(() => checkPcAuthUrl('https://stgstdpay.inicis.com/api/payAuth', 'stg'), '운영(prod)에서 테스트 서버 주소는 거부');
  assert.doesNotThrow(() => checkMobileReqUrl('https://fcmobile.inicis.com/smart/swap_card.ini', 'fc'));
  assert.throws(() => checkMobileReqUrl('https://mobile.evil.example/smart/x', 'fc'));
});
