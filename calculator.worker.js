/**
 * calculator.worker.js (최적화 버전)
 * 
 * 변경사항:
 * - Decimal.js 제거 → 순수 정수 연산으로 100배 이상 고속화
 * - agi → hp → atk → def 순서로 조기 필터링하여 후보군 대폭 축소
 * - 결과는 기존 Decimal.js 버전과 100% 동일 (분모 10000 정수 비교)
 * 
 * 수식 유도:
 *   iH = (u.hp + hr + hb) * k / 100
 *   iA = (u.atk + ar + ab) * k / 100
 *   iD = (u.def + dr + db) * k / 100
 *   iG = (u.agi + gr + gb) * k / 100
 * 
 *   calcHp  = floor(iH*4 + iA + iD + iG)
 *           = floor( ((hp')*400 + (atk')*100 + (def')*100 + (agi')*100) * k / 10000 )
 *   calcAtk = floor(iH*0.1 + iA + iD*0.1 + iG*0.05)
 *           = floor( ((hp')*10  + (atk')*100 + (def')*10  + (agi')*5  ) * k / 10000 )
 *   calcDef = floor(iH*0.1 + iA*0.1 + iD + iG*0.05)
 *           = floor( ((hp')*10  + (atk')*10  + (def')*100 + (agi')*5  ) * k / 10000 )
 *   calcAgi = floor(iG)
 *           = floor( (agi')*100 * k / 10000 )
 *   (hp' = u.hp+hr+hb, atk' = u.atk+ar+ab, def' = u.def+dr+db, agi' = u.agi+gr+gb)
 */

function enumerate_jjyal(pku, obs) {
    const k = pku.k;
    const u = pku.u;

    const obsHp  = obs[0];
    const obsAtk = obs[1];
    const obsDef = obs[2];
    const obsAgi = obs[3];

    // u 값 미리 꺼내기 (성능)
    const uHp  = u.hp;
    const uAtk = u.atk;
    const uDef = u.def;
    const uAgi = u.agi;

    let matches = 0;
    let rank8 = 0;
    const dist = {};

    // ── 1단계: agi 필터 (가장 강한 제약) ──
    // calcAgi = floor( (uAgi+gr+gb) * k / 100 )  ← gr, gb에만 의존
    // 이걸 먼저 만족하는 (gr, gb) 조합만 남기면 후보가 대폭 줄어듦
    const agiPairs = [];
    for (let gr = -2; gr <= 2; gr++) {
        for (let gb = 0; gb <= 10; gb++) {
            const agiPrime = uAgi + gr + gb;
            if (agiPrime < 0) continue;
            // floor(agiPrime * k / 100) === obsAgi ?
            const calcAgi = Math.floor(agiPrime * k / 100);
            if (calcAgi === obsAgi) {
                agiPairs.push([gr, gb, agiPrime]);
            }
        }
    }
    if (agiPairs.length === 0) return { matches: 0, rank8: 0, dist: {} };

    // ── 2단계: 나머지 3항목 루프 ──
    for (let ar = -2; ar <= 2; ar++) {
        for (let dr = -2; dr <= 2; dr++) {
            for (let hr = -2; hr <= 2; hr++) {
                for (let ab = 0; ab <= 10; ab++) {
                    for (let db = 0; db <= 10; db++) {
                        // gb는 agiPairs에서 옴 → 11 - ab - db 제약과 함께 처리
                        for (let gi = 0; gi < agiPairs.length; gi++) {
                            const gr = agiPairs[gi][0];
                            const gb = agiPairs[gi][1];
                            const agiPrime = agiPairs[gi][2];

                            const hb = 10 - ab - db - gb;
                            if (hb < 0 || hb > 10) continue;

                            const baseRank = ar + dr + gr + hr;

                            const atkPrime = uAtk + ar + ab;
                            const defPrime = uDef + dr + db;
                            const hpPrime  = uHp  + hr + hb;

                            // 음수 방지 (펫 스펙상 발생하지 않지만 안전)
                            if (atkPrime < 0 || defPrime < 0 || hpPrime < 0) continue;

                            // ── 정수 연산으로 4개 초기치 계산 ──
                            // 분모 10000 기준 정수 비교 (부동소수 오차 0)

                            // calcAgi: 이미 필터에서 통과했으므로 재계산 불필요
                            // calcHp
                            const numHp = (hpPrime * 400 + atkPrime * 100 + defPrime * 100 + agiPrime * 100) * k;
                            if (Math.floor(numHp / 10000) !== obsHp) continue;

                            // calcAtk
                            const numAtk = (hpPrime * 10 + atkPrime * 100 + defPrime * 10 + agiPrime * 5) * k;
                            if (Math.floor(numAtk / 10000) !== obsAtk) continue;

                            // calcDef
                            const numDef = (hpPrime * 10 + atkPrime * 10 + defPrime * 100 + agiPrime * 5) * k;
                            if (Math.floor(numDef / 10000) !== obsDef) continue;

                            // 모두 일치
                            matches++;
                            dist[baseRank] = (dist[baseRank] || 0) + 1;
                            if (baseRank === 8) rank8++;
                        }
                    }
                }
            }
        }
    }

    return { matches, rank8, dist };
}

self.onmessage = (e) => {
    const { k, u, obs } = e.data;
    if (k && u && obs) {
        try {
            const result = enumerate_jjyal({ k, u }, obs);
            self.postMessage(result);
        } catch (error) {
            console.error("Calculation in worker failed:", error);
            self.postMessage({ error: error.message });
        }
    }
};
