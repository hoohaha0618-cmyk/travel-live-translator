/* Travel Live Translator — 여행 구문·의도 분류·시나리오·내장 폴백 사전
 * 모든 문장은 여행 상황용 자체 작성 콘텐츠입니다. 개인정보 없음.
 */
(function (global) {
  'use strict';

  /* ───────────────────────── 의도 분류 카테고리 ───────────────────────── */
  /* cap: 키워드 한 개가 기여할 수 있는 최대 점수(흔한 인사말이 과점하지 않게) */
  const CATEGORIES = [
    {
      id: 'checkin', emoji: '🏨', label: '체크인·예약', cap: 10,
      kw: ['check-in', 'check in', 'checkin', 'check out', 'checkout', 'reservation', 'booked', 'booking', 'passport', 'night', 'nights', 'staying', 'stay', 'luggage', 'key', 'room', 'double room', 'table for', 'how many people', 'party', 'seats', 'under the name', 'your name', 'my name is', 'welcome to',
        'チェックイン', 'チェックアウト', 'ご予約', '予約', 'パスポート', '部屋', '鍵', '泊', '宿泊', '何名様', 'お名前', '荷物', 'ルーム',
        '체크인', '체크아웃', '예약', '여권', '방', '열쇠', '박', '숙박', '이름', '짐', '인원', '명이세요', '몇 분이세요', '자리']
    },
    {
      id: 'order', emoji: '🍽️', label: '주문·추천', cap: 10,
      kw: ['order', 'menu', 'recommend', 'recommendation', 'drink', 'drinks', 'appetizer', 'main dish', 'dish', 'popular', 'try it', 'ready to order', 'course', 'salmon', 'ramen', 'sushi', 'beer', 'coffee', 'tea', 'food',
        'ご注文', '注文', 'メニュー', 'おすすめ', '飲み物', 'お飲み物', '料理', '人気', 'コース', 'サーモン', 'ラーメン', 'ビール', 'コーヒー',
        '주문', '메뉴', '추천', '음료', '마실', '인기', '요리', '드시겠', '한 잔', '맥주', '커피', '음식']
    },
    {
      id: 'shopping', emoji: '🛍️', label: '쇼핑·옵션', cap: 10,
      kw: ['try it on', 'try on', 'size', 'color', 'colour', 'blue', 'white', 'black', 'red', 'looking for', 'how does it fit', 'smaller', 'larger', 'other colors', 'in stock', 'fits', 'wear', 'jacket', 'shirt', 'shoes',
        '試着', 'サイズ', '色', '在庫', '別の色', 'お好み', '青', '白', '黒', 'ジャケット', '靴',
        '입어', '사이즈', '색깔', '색상', '찾으시', '재고', '다른 색', '신어', '파란', '흰색', '검은']
    },
    {
      id: 'allergy', emoji: '⚠️', label: '알레르기·요청', cap: 10,
      kw: ['allergy', 'allergic', 'peanut', 'peanuts', 'nuts', 'vegetarian', 'gluten', 'without', 'no sauce', 'extra', 'remove', 'spicy', 'dairy', 'pork', 'no ice', 'strong', 'weak', 'less',
        'アレルギー', '抜き', '抜いて', '辛い', '辛く', '野菜', 'なしで', '苦手', '少なめ', '多め',
        '알레르기', '땅콩', '견과', '채식', '빼고', '빼주', '안 매', '안 맵', '맵지', '돼지', '추가', '소스', '적게']
    },
    {
      id: 'price', emoji: '💳', label: '가격·결제', cap: 10,
      kw: ['how much', 'price', 'pay', 'card', 'cash', 'total', 'receipt', 'tax', 'discount', 'yen', 'dollars', 'sign here', 'that will be', 'bill', 'check please', 'charge', 'change',
        'いくら', 'お会計', '会計', 'カード', '現金', 'レシート', '円', 'サイン', '支払い', '税', '割引', 'お釣り',
        '얼마', '가격', '계산', '카드', '현금', '영수증', '합계', '세금', '할인', '사인', '결제', '거스름']
    },
    {
      id: 'taxi', emoji: '🚕', label: '택시·이동', cap: 10,
      kw: ['taxi', 'destination', 'address', 'meter', 'stop here', 'take me', 'pull over', 'which side', 'where are you going', 'drop me', 'drive', 'stop on', 'almost there', 'get off', 'terminal', 'airport',
        'タクシー', '行き先', '住所', '止めて', '止め', '降ろして', 'どちらまで', 'どちら側', '場所', '空港', '着きます',
        '택시', '목적지', '주소', '세워', '내려', '어디까지', '어디로', '어느 쪽', '공항', '다 왔']
    },
    {
      id: 'directions', emoji: '🧭', label: '길 안내', cap: 10,
      kw: ['where is', "where's", 'where did', 'where you', 'how to get', 'how do i get', 'station', 'exit', 'left', 'right', 'straight', 'map', 'far', 'walk', 'across the street', 'near', 'upstairs', 'downstairs', 'floor', 'street', 'left it',
        'どこ', '駅', '出口', '右', '左', 'まっすぐ', '近く', '遠い', '何階', '向かい', '道', '角', '曲がる',
        '어디', '역', '출구', '오른쪽', '왼쪽', '직진', '지도', '멀', '걸어', '건너편', '근처', '층', '길']
    },
    {
      id: 'time', emoji: '🕒', label: '시간·운영', cap: 10,
      kw: ['what time', 'open', 'opens', 'close', 'closes', 'until', 'hour', 'hours', 'minute', 'minutes', 'today', 'tomorrow', 'schedule', 'breakfast', 'how long', 'ready in', 'about twenty', 'it takes', 'a.m.', 'p.m.', 'morning',
        '何時', '営業', '開いて', '閉まる', '時間', '分', '今日', '明日', '朝食', 'かかります', '時から', 'まで', '待って', 'ほどででき', 'できます',
        '몇 시', '시간', '영업', '열어', '열고', '닫', '분', '오늘', '내일', '아침', '조식', '걸려', '걸리', '준비', '기다려']
    },
    {
      id: 'help', emoji: '🆘', label: '문제·도움', cap: 6,
      kw: ['help', 'problem', 'lost', 'lose', 'sick', 'hospital', 'police', 'wrong', 'cancel', 'broken', "don't understand", 'slow down', 'again', 'wallet', 'find it', 'are you okay', 'worry', 'stay here', 'excuse me', 'okay?',
        '助けて', '困って', '病院', '警察', '交番', '分からない', 'もう一度', '大丈夫', 'なくし', '財布', '心配', '探し', '手伝い',
        '도와', '도움', '문제', '잃어버', '없어졌', '아파', '병원', '경찰', '파출소', '취소', '고장', '못 알아', '다시 말', '천천히', '지갑', '걱정', '괜찮', '기억나', '찾아']
    },
    {
      id: 'thanks', emoji: '🙏', label: '감사·마무리', cap: 4,
      kw: ['thank', 'thanks', 'appreciate', 'bye', 'goodbye', 'see you', 'have a nice', 'take care', 'nice day', 'welcome again',
        'ありがとう', 'また', 'さようなら', 'いってらっしゃい', 'お気をつけて', 'ごゆっくり', 'またお越し',
        '감사', '고마', '고맙', '안녕히', '또 뵙', '즐거운', '조심히', '잘 가']
    },
    {
      id: 'greeting', emoji: '👋', label: '인사', cap: 4,
      kw: ['hello', 'hi', 'welcome', 'good morning', 'good evening', 'good afternoon', 'how are you', 'nice to meet', 'can i help you', 'how can i help', 'what can i do',
        'いらっしゃいませ', 'こんにちは', 'こんばんは', 'おはよう', 'よろしく', 'いかが',
        '안녕하세요', '환영', '반갑', '어서 오', '도와드릴', '찾으시는']
    },
    {
      id: 'general', emoji: '💬', label: '기본 표현', cap: 0, kw: []
    }
  ];

  /* ───────────────────────── 다음 대답 제안 (EN / JA) ───────────────────────── */
  /* [원문, 한국어 뜻, 한글 발음] */
  const SUGGESTIONS = {
    greeting: {
      en: [
        ['Hello! Nice to meet you.', '안녕하세요! 만나서 반갑습니다.', '헬로우! 나이스 투 미츄.'],
        ["Hi, we'd like a table for two.", '안녕하세요, 두 명 자리 부탁드려요.', '하이, 위드 라이크 어 테이블 포 투.'],
        ["Thank you. We're happy to be here.", '감사합니다. 와서 기뻐요.', '땡큐. 위어 해피 투 비 히어.']
      ],
      ja: [
        ['こんにちは。はじめまして。', '안녕하세요. 처음 뵙겠습니다.', '콘니치와. 하지메마시테.'],
        ['すみません、2人です。', '저기요, 두 명이에요.', '스미마센, 후타리데스.'],
        ['ありがとうございます。うれしいです。', '감사합니다. 기뻐요.', '아리가토오 고자이마스. 우레시이데스.']
      ]
    },
    checkin: {
      en: [
        ['Yes, I have a reservation under Kim.', '네, 김으로 예약했습니다.', '예스, 아이 해브 어 레저베이션 언더 킴.'],
        ['Here is my passport.', '여권 여기 있습니다.', '히어 이즈 마이 패스포트.'],
        ['Could I leave my luggage here first?', '짐을 먼저 맡길 수 있을까요?', '쿠드 아이 리브 마이 러기지 히어 퍼스트?']
      ],
      ja: [
        ['はい、キムで予約しています。', '네, 김으로 예약했어요.', '하이, 키무데 요야쿠 시테이마스.'],
        ['パスポートはこちらです。', '여권 여기 있습니다.', '파스포오토와 코치라데스.'],
        ['荷物を先に預かってもらえますか？', '짐을 먼저 맡길 수 있을까요?', '니모츠오 사키니 아즈캇테 모라에마스카?']
      ]
    },
    order: {
      en: [
        ["Yes, I'd like to order this one.", '네, 이걸로 주문할게요.', '예스, 아잇 라이크 투 오더 디스 원.'],
        ['What do you recommend?', '추천 메뉴가 뭐예요?', '왓 두 유 레커멘드?'],
        ['One salmon rice bowl and a beer, please.', '연어 덮밥 하나랑 맥주 한 잔 주세요.', '원 새먼 라이스 볼 앤드 어 비어, 플리즈.']
      ],
      ja: [
        ['はい、これを注文したいです。', '네, 이걸로 주문할게요.', '하이, 코레오 츄우몬 시타이데스.'],
        ['おすすめは何ですか？', '추천 메뉴가 뭐예요?', '오스스메와 난데스카?'],
        ['サーモン丼とビールを一つずつお願いします。', '연어 덮밥이랑 맥주 하나씩 주세요.', '사아몬동토 비이루오 히토츠즈츠 오네가이시마스.']
      ]
    },
    shopping: {
      en: [
        ['Can I try this on?', '이거 입어봐도 될까요?', '캔 아이 트라이 디스 온?'],
        ['Do you have a smaller size?', '더 작은 사이즈 있어요?', '두 유 해브 어 스몰러 사이즈?'],
        ["I'll take the blue one.", '파란색으로 할게요.', '아일 테이크 더 블루 원.']
      ],
      ja: [
        ['試着してもいいですか？', '입어봐도 될까요?', '시챠쿠 시테모 이이데스카?'],
        ['もっと小さいサイズはありますか？', '더 작은 사이즈 있어요?', '못토 치이사이 사이즈와 아리마스카?'],
        ['青い方にします。', '파란 걸로 할게요.', '아오이 호오니 시마스.']
      ]
    },
    allergy: {
      en: [
        ["I'm allergic to peanuts.", '땅콩 알레르기가 있어요.', '아임 얼러직 투 피넛츠.'],
        ['Could you make it not spicy, please?', '안 맵게 해 주실 수 있나요?', '쿠드 유 메이크 잇 낫 스파이시, 플리즈?'],
        ['No sauce, please. Thank you.', '소스는 빼 주세요. 감사합니다.', '노 소스, 플리즈. 땡큐.']
      ],
      ja: [
        ['ピーナッツアレルギーがあります。', '땅콩 알레르기가 있어요.', '피이나앗츠 아레루기이 가 아리마스.'],
        ['辛くしないでもらえますか？', '안 맵게 해 주실 수 있나요?', '카라쿠 시나이데 모라에마스카?'],
        ['ソースなしでお願いします。', '소스는 빼 주세요.', '소오스 나시데 오네가이시마스.']
      ]
    },
    price: {
      en: [
        ['How much is it in total?', '전체 얼마예요?', '하우 머치 이즈 잇 인 토탈?'],
        ['Can I pay by card?', '카드로 결제할 수 있나요?', '캔 아이 페이 바이 카드?'],
        ['Could I have a receipt, please?', '영수증 주실 수 있나요?', '쿠드 아이 해브 어 리시트, 플리즈?']
      ],
      ja: [
        ['全部でいくらですか？', '전체 얼마예요?', '젠부데 이쿠라데스카?'],
        ['カードで払えますか？', '카드로 결제할 수 있나요?', '카아도데 하라에마스카?'],
        ['レシートをいただけますか？', '영수증 받을 수 있을까요?', '레시이토오 이타다케마스카?']
      ]
    },
    taxi: {
      en: [
        ['To this address, please.', '이 주소로 가 주세요.', '투 디스 어드레스, 플리즈.'],
        ['Please stop here.', '여기서 세워 주세요.', '플리즈 스탑 히어.'],
        ['How long will it take?', '얼마나 걸려요?', '하우 롱 윌 잇 테이크?']
      ],
      ja: [
        ['この住所までお願いします。', '이 주소로 가 주세요.', '코노 쥬우쇼마데 오네가이시마스.'],
        ['ここで止めてください。', '여기서 세워 주세요.', '코코데 토메테 쿠다사이.'],
        ['どのくらいかかりますか？', '얼마나 걸려요?', '도노쿠라이 카카리마스카?']
      ]
    },
    directions: {
      en: [
        ['Where is the station?', '역이 어디에 있어요?', '웨어 이즈 더 스테이션?'],
        ['Is it far from here?', '여기서 멀어요?', '이즈 잇 파 프롬 히어?'],
        ['Could you show me on the map?', '지도에서 보여 주시겠어요?', '쿠드 유 쇼우 미 온 더 맵?']
      ],
      ja: [
        ['駅はどこですか？', '역이 어디예요?', '에키와 도코데스카?'],
        ['ここから遠いですか？', '여기서 멀어요?', '코코카라 토오이데스카?'],
        ['地図で見せてもらえますか？', '지도에서 보여 주시겠어요?', '치즈데 미세테 모라에마스카?']
      ]
    },
    time: {
      en: [
        ['What time do you open?', '몇 시에 열어요?', '왓 타임 두 유 오픈?'],
        ["We'll come back at seven.", '7시에 다시 올게요.', '위일 컴 백 앳 세븐.'],
        ["Okay, we'll wait. Thank you.", '알겠어요, 기다릴게요. 감사합니다.', '오케이, 위일 웨이트. 땡큐.']
      ],
      ja: [
        ['何時に開きますか？', '몇 시에 열어요?', '난지니 아키마스카?'],
        ['7時にまた来ます。', '7시에 다시 올게요.', '시치지니 마타 키마스.'],
        ['はい、待ちます。ありがとうございます。', '네, 기다릴게요. 감사합니다.', '하이, 마치마스. 아리가토오 고자이마스.']
      ]
    },
    help: {
      en: [
        ['I lost my wallet. Can you help me?', '지갑을 잃어버렸어요. 도와주세요.', '아이 로스트 마이 월릿. 캔 유 헬프 미?'],
        ["Sorry, I don't understand. Could you say it again?", '죄송하지만 못 알아들었어요. 다시 말해 주시겠어요?', '쏘리, 아이 돈트 언더스탠드. 쿠드 유 세이 잇 어게인?'],
        ['Please call the police for me.', '경찰에 전화해 주세요.', '플리즈 콜 더 폴리스 포 미.']
      ],
      ja: [
        ['財布をなくしました。助けてください。', '지갑을 잃어버렸어요. 도와주세요.', '사이후오 나쿠시마시타. 타스케테 쿠다사이.'],
        ['すみません、分かりません。もう一度言ってもらえますか？', '죄송하지만 못 알아들었어요. 다시 말해 주시겠어요?', '스미마센, 와카리마센. 모오이치도 잇테 모라에마스카?'],
        ['警察を呼んでもらえますか？', '경찰을 불러 주실 수 있나요?', '케이사츠오 욘데 모라에마스카?']
      ]
    },
    thanks: {
      en: [
        ['Thank you so much for your help.', '도와주셔서 정말 감사합니다.', '땡큐 소 머치 포 유어 헬프.'],
        ['We had a great time. Goodbye!', '정말 즐거웠어요. 안녕히 계세요!', '위 해드 어 그레이트 타임. 굿바이!'],
        ['Have a nice day!', '좋은 하루 보내세요!', '해브 어 나이스 데이!']
      ],
      ja: [
        ['手伝ってくれてありがとうございます。', '도와주셔서 정말 감사합니다.', '테츠닷테 쿠레테 아리가토오 고자이마스.'],
        ['とても楽しかったです。さようなら！', '정말 즐거웠어요. 안녕히 계세요!', '토테모 타노시캇타데스. 사요오나라!'],
        ['良い一日を！', '좋은 하루 보내세요!', '요이 이치니치오!']
      ]
    },
    general: {
      en: [
        ["Yes, that's right. Thank you.", '네, 맞아요. 감사합니다.', '예스, 댓츠 라이트. 땡큐.'],
        ['Could you say that again, please?', '다시 한번 말해 주시겠어요?', '쿠드 유 세이 댓 어게인, 플리즈?'],
        ['One moment, please.', '잠시만요.', '원 모먼트, 플리즈.']
      ],
      ja: [
        ['はい、そうです。ありがとうございます。', '네, 맞아요. 감사합니다.', '하이, 소오데스. 아리가토오 고자이마스.'],
        ['もう一度言ってもらえますか？', '다시 한번 말해 주시겠어요?', '모오이치도 잇테 모라에마스카?'],
        ['少々お待ちください。', '잠시만 기다려 주세요.', '쇼오쇼오 오마치 쿠다사이.']
      ]
    }
  };

  /* ───────────────────────── 시나리오 데모 (마이크 없이 바로 체험) ───────────────────────── */
  const SCENARIOS = [
    {
      id: 'hotel', emoji: '🏨', name: '호텔 체크인', desc: '프런트 직원과 체크인', accent: '#5B9CFF',
      steps: [
        { en: 'Good evening! Welcome to Sapporo Grand Hotel.', ja: 'いらっしゃいませ。サッポログランドホテルへようこそ。', ko: '안녕하세요! 삿포로 그랜드 호텔에 오신 것을 환영합니다.' },
        { en: 'Do you have a reservation with us?', ja: 'ご予約はございますか？', ko: '예약하셨나요?' },
        { en: 'May I see your passport, please?', ja: 'パスポートをお見せいただけますか？', ko: '여권을 보여 주시겠어요?' },
        { en: "You're staying three nights, in a double room on the 8th floor. Here is your key.", ja: '3泊、8階のダブルルームです。こちらが鍵です。', ko: '3박, 8층 더블룸입니다. 열쇠는 여기 있습니다.' },
        { en: 'Breakfast is from 7 to 10 a.m. on the second floor. Enjoy your stay!', ja: '朝食は2階で7時から10時までです。ごゆっくりお過ごしください。', ko: '조식은 2층에서 오전 7시부터 10시까지입니다. 편하게 지내세요!' }
      ]
    },
    {
      id: 'restaurant', emoji: '🍽️', name: '식당 주문', desc: '웨이터와 주문·추천', accent: '#FFB24B',
      steps: [
        { en: 'Good evening. Do you have a reservation?', ja: 'こんばんは。ご予約はございますか？', ko: '안녕하세요. 예약하셨나요?' },
        { en: 'How many people are in your party?', ja: '何名様ですか？', ko: '몇 분이세요?' },
        { en: 'Here is the menu. Can I get you something to drink?', ja: 'メニューです。お飲み物はいかがですか？', ko: '메뉴입니다. 음료는 무엇으로 하시겠어요?' },
        { en: 'Our salmon rice bowl is very popular. Would you like to try it?', ja: 'サーモン丼がとても人気です。いかがですか？', ko: '연어 덮밥이 아주 인기예요. 한번 드셔 보시겠어요?' },
        { en: 'Are you allergic to anything?', ja: 'アレルギーはございますか？', ko: '알레르기가 있으신가요?' },
        { en: 'Sure. Your food will be ready in ten minutes.', ja: '承知しました。お料理は10分ほどでできます。', ko: '네. 음식은 10분 정도면 준비됩니다.' }
      ]
    },
    {
      id: 'taxi', emoji: '🚕', name: '택시 이동', desc: '기사님께 목적지·결제', accent: '#3DDC97',
      steps: [
        { en: 'Where are you going?', ja: 'どちらまで行きますか？', ko: '어디로 가시나요?' },
        { en: 'Could you show me the address?', ja: '住所を見せていただけますか？', ko: '주소를 보여 주시겠어요?' },
        { en: 'It takes about twenty minutes. Is that okay?', ja: '20分ほどかかりますが、大丈夫ですか？', ko: '20분 정도 걸리는데 괜찮으세요?' },
        { en: "We're almost there. Which side should I stop on?", ja: 'もうすぐ着きます。どちら側に止めましょうか？', ko: '거의 다 왔습니다. 어느 쪽에 세워 드릴까요?' },
        { en: 'That will be 1,800 yen. Cash or card?', ja: '1,800円です。現金かカードですか？', ko: '1,800엔입니다. 현금이세요, 카드세요?' }
      ]
    },
    {
      id: 'shopping', emoji: '🛍️', name: '쇼핑·결제', desc: '가게에서 옵션·계산', accent: '#C59BFF',
      steps: [
        { en: 'Welcome! Can I help you find something?', ja: 'いらっしゃいませ。何かお探しですか？', ko: '어서 오세요! 뭔가 찾으시는 게 있으세요?' },
        { en: 'This one is 4,800 yen. Do you want to try it on?', ja: 'こちらは4,800円です。試着されますか？', ko: '이건 4,800엔입니다. 입어 보시겠어요?' },
        { en: 'We have it in blue and white. Which color do you like?', ja: '青と白がございます。どの色がお好みですか？', ko: '파란색과 흰색이 있어요. 어떤 색이 좋으세요?' },
        { en: 'Would you like to pay by card or cash?', ja: 'お支払いはカードか現金ですか？', ko: '결제는 카드나 현금으로 하시겠어요?' },
        { en: 'Please sign here. Here is your receipt.', ja: 'こちらにサインをお願いします。レシートです。', ko: '여기에 서명해 주세요. 영수증입니다.' }
      ]
    },
    {
      id: 'help', emoji: '🆘', name: '문제·도움', desc: '길을 잃었을 때', accent: '#FF6B7A',
      steps: [
        { en: 'Excuse me, are you okay? Can I help you?', ja: 'すみません、大丈夫ですか？お手伝いしましょうか？', ko: '여기요, 괜찮으세요? 도와드릴까요?' },
        { en: 'Did you lose your wallet?', ja: '財布をなくしましたか？', ko: '지갑을 잃어버리셨어요?' },
        { en: "Let's go to the police box together. It's just across the street.", ja: '一緒に警察へ行きましょう。道の向こう側です。', ko: '같이 파출소에 가요. 길 건너편에 있어요.' },
        { en: 'Do you know where you left it?', ja: 'どこに置き忘れたか覚えていますか？', ko: '어디에 두고 오셨는지 기억나세요?' },
        { en: "Don't worry. We'll find it together. Please stay here.", ja: '心配しないでください。一緒に探します。ここで待っていてください。', ko: '걱정 마세요. 같이 찾아드릴게요. 여기서 기다려 주세요.' }
      ]
    }
  ];

  /* ───────────────────────── 내장 폴백 사전 (무료 번역 서버 불통·한도 초과·이상 응답 시) ───────────────────────── */
  /* 여행 실전 문장 60+ · 일본어/영어 한글 발음(pron) 포함 — 모든 문장 자체 작성, 개인정보 없음 */
  const DICT = [
    { ko: '안녕하세요', en: 'Hello.', ja: 'こんにちは。', jaPron: '콘니치와', enPron: '헬로우' },
    { ko: '감사합니다', en: 'Thank you.', ja: 'ありがとうございます。', jaPron: '아리가토오 고자이마스', enPron: '땡큐' },
    { ko: '고맙습니다', en: 'Thank you.', ja: 'ありがとうございます。', jaPron: '아리가토오 고자이마스', enPron: '땡큐' },
    { ko: '죄송합니다', en: "I'm sorry.", ja: 'すみません。', jaPron: '스미마센', enPron: '아임 쏘리' },
    { ko: '실례합니다', en: 'Excuse me.', ja: 'すみません。', jaPron: '스미마센', enPron: '엑스큐즈 미' },
    { ko: '여기요', en: 'Excuse me!', ja: 'すみません！', jaPron: '스미마센', enPron: '엑스큐즈 미' },
    { ko: '괜찮아요', en: "It's okay.", ja: '大丈夫です。', jaPron: '다이죠오부데스', enPron: '잇츠 오케이' },
    { ko: '잠시만요', en: 'One moment, please.', ja: '少々お待ちください。', jaPron: '쇼오쇼오 오마치 쿠다사이', enPron: '원 모먼트 플리즈' },
    { ko: '알겠습니다', en: 'I understand.', ja: 'わかりました。', jaPron: '와카리마시타', enPron: '아이 언더스탠드' },
    { ko: '네', en: 'Yes.', ja: 'はい。', jaPron: '하이', enPron: '예스' },
    { ko: '아니요', en: 'No.', ja: 'いいえ。', jaPron: '이이에', enPron: '노' },
    { ko: '얼마예요', en: 'How much is it?', ja: 'いくらですか？', jaPron: '이쿠라데스카', enPron: '하우 머치 이즈 잇' },
    { ko: '이것은 얼마예요', en: 'How much is this?', ja: 'これはいくらですか？', jaPron: '코레와 이쿠라데스카', enPron: '하우 머치 이즈 디스' },
    { ko: '카드로 계산할게요', en: "I'll pay by card.", ja: 'カードでお願いします。', jaPron: '카아도데 오네가이시마스', enPron: '아일 페이 바이 카드' },
    { ko: '현금으로 계산할게요', en: "I'll pay in cash.", ja: '現金でお願いします。', jaPron: '겐킨데 오네가이시마스', enPron: '아일 페이 인 캐시' },
    { ko: '영수증 주세요', en: 'A receipt, please.', ja: 'レシートをください。', jaPron: '레시이토오 쿠다사이', enPron: '어 리시트 플리즈' },
    { ko: '계산해 주세요', en: 'Check, please.', ja: 'お会計をお願いします。', jaPron: '오카이케이오 오네가이시마스', enPron: '체크 플리즈' },
    { ko: '봉투 주세요', en: 'A bag, please.', ja: '袋をください。', jaPron: '후쿠로오 쿠다사이', enPron: '어 백 플리즈' },
    { ko: '여권 여기 있습니다', en: 'Here is my passport.', ja: 'パスポートはこちらです。', jaPron: '파스포오토와 코치라데스', enPron: '히어 이즈 마이 패스포트' },
    { ko: '예약했습니다', en: 'I have a reservation.', ja: '予約しました。', jaPron: '요야쿠 시마시타', enPron: '아이 해브 어 레저베이션' },
    { ko: '예약하고 싶어요', en: "I'd like to make a reservation.", ja: '予約したいです。', jaPron: '요야쿠 시타이데스', enPron: '아이드 라이크 투 메이크 어 레저베이션' },
    { ko: '예약 확인해 주세요', en: 'Could you check my reservation?', ja: '予約を確認してもらえますか？', jaPron: '요야쿠오 카쿠닌 시테 모라에마스카', enPron: '쿠드 유 체크 마이 레저베이션' },
    { ko: '체크인 하려고 합니다', en: "I'd like to check in.", ja: 'チェックインをお願いします。', jaPron: '쳇쿠인오 오네가이시마스', enPron: '아이드 라이크 투 체크 인' },
    { ko: '체크아웃은 몇 시예요', en: 'What time is check-out?', ja: 'チェックアウトは何時ですか？', jaPron: '쳇쿠아우토와 난지데스카', enPron: '왓 타임 이즈 체크아웃' },
    { ko: '조식은 몇 시부터예요', en: 'What time is breakfast?', ja: '朝食は何時からですか？', jaPron: '쵸오쇼쿠와 난지카라데스카', enPron: '왓 타임 이즈 브렉퍼스트' },
    { ko: '짐을 맡길 수 있나요', en: 'Can I leave my luggage here?', ja: '荷物を預かってもらえますか？', jaPron: '니모츠오 아즈캇테 모라에마스카', enPron: '캔 아이 리브 마이 러기지 히어' },
    { ko: '방에 물이 안 나와요', en: 'There is no water in my room.', ja: '部屋に水が出ません。', jaPron: '헤야니 미즈가 데마센', enPron: '데어 이즈 노 워터 인 마이 룸' },
    { ko: '에어컨이 안 돼요', en: "The air conditioner doesn't work.", ja: 'エアコンがつきません。', jaPron: '에아콘가 츠키마센', enPron: '디 에어컨디셔너 더즌트 워크' },
    { ko: '화장실이 어디예요', en: 'Where is the restroom?', ja: 'トイレはどこですか？', jaPron: '토이레와 도코데스카', enPron: '웨어 이즈 더 레스트룸' },
    { ko: '역이 어디예요', en: 'Where is the station?', ja: '駅はどこですか？', jaPron: '에키와 도코데스카', enPron: '웨어 이즈 더 스테이션' },
    { ko: '여기가 어디예요', en: 'Where am I?', ja: 'ここはどこですか？', jaPron: '코코와 도코데스카', enPron: '웨어 엠 아이' },
    { ko: '길을 잃었어요', en: "I'm lost.", ja: '道に迷いました。', jaPron: '미치니 마요이마시타', enPron: '아임 로스트' },
    { ko: '이 근처에 약국이 있어요', en: 'Is there a pharmacy near here?', ja: 'この近くに薬局はありますか？', jaPron: '코노 치카쿠니 얏쿄쿠와 아리마스카', enPron: '이즈 데어 어 파머시 니어 히어' },
    { ko: '여기서 멀어요', en: 'Is it far from here?', ja: 'ここから遠いですか？', jaPron: '코코카라 토오이데스카', enPron: '이즈 잇 파 프롬 히어' },
    { ko: '얼마나 걸려요', en: 'How long does it take?', ja: 'どのくらいかかりますか？', jaPron: '도노쿠라이 카카리마스카', enPron: '하우 롱 더즈 잇 테이크' },
    { ko: '물 좀 주세요', en: 'Water, please.', ja: 'お水をください。', jaPron: '오미즈오 쿠다사이', enPron: '워터 플리즈' },
    { ko: '숟가락 좀 주세요', en: 'A spoon, please.', ja: 'スプーンをください。', jaPron: '스푸운오 쿠다사이', enPron: '어 스푼 플리즈' },
    { ko: '따뜻한 거 주세요', en: 'Something hot, please.', ja: '温かいものをください。', jaPron: '아타타카이 모노오 쿠다사이', enPron: '썸띵 핫 플리즈' },
    { ko: '이거 빼고 주세요', en: 'Without this, please.', ja: 'これは抜きでお願いします。', jaPron: '코레와 누키데 오네가이시마스', enPron: '위드아웃 디스 플리즈' },
    { ko: '안 매운 걸로 주세요', en: 'Not spicy, please.', ja: '辛くしないでください。', jaPron: '카라쿠 시나이데 쿠다사이', enPron: '낫 스파이시 플리즈' },
    { ko: '하나 더 주세요', en: 'One more, please.', ja: 'もう一つください。', jaPron: '모오 히토츠 쿠다사이', enPron: '원 모어 플리즈' },
    { ko: '두 명이에요', en: 'For two people.', ja: '二人です。', jaPron: '후타리데스', enPron: '포 투 피플' },
    { ko: '추천 메뉴가 뭐예요', en: 'What do you recommend?', ja: 'おすすめは何ですか？', jaPron: '오스스메와 난데스카', enPron: '왓 두 유 레커멘드' },
    { ko: '이걸로 주문할게요', en: "I'll order this.", ja: 'これをください。', jaPron: '코레오 쿠다사이', enPron: '아일 오더 디스' },
    { ko: '포장해 주세요', en: 'To go, please.', ja: '持ち帰りでお願いします。', jaPron: '모치카에리데 오네가이시마스', enPron: '투 고 플리즈' },
    { ko: '다 됐어요', en: "That's all, thank you.", ja: '以上です。ありがとうございます。', jaPron: '이죠오데스. 아리가토오 고자이마스', enPron: '댓츠 올 땡큐' },
    { ko: '땅콩 알레르기가 있어요', en: "I'm allergic to peanuts.", ja: 'ピーナッツアレルギーがあります。', jaPron: '피이나앗츠 아레루기이가 아리마스', enPron: '아임 얼러직 투 피넛츠' },
    { ko: '입어봐도 될까요', en: 'Can I try this on?', ja: '試着してもいいですか？', jaPron: '시챠쿠 시테모 이이데스카', enPron: '캔 아이 트라이 디스 온' },
    { ko: '더 큰 사이즈 있어요', en: 'Do you have a bigger size?', ja: 'もっと大きいサイズはありますか？', jaPron: '못토 오오키이 사이즈와 아리마스카', enPron: '두 유 해브 어 비거 사이즈' },
    { ko: '다른 색 있어요', en: 'Do you have another color?', ja: '別の色はありますか？', jaPron: '베츠노 이로와 아리마스카', enPron: '두 유 해브 어나더 컬러' },
    { ko: '택시를 불러 주세요', en: 'Please call a taxi.', ja: 'タクシーを呼んでください。', jaPron: '타쿠시이오 욘데 쿠다사이', enPron: '플리즈 콜 어 택시' },
    { ko: '이 주소로 가 주세요', en: 'To this address, please.', ja: 'この住所までお願いします。', jaPron: '코노 쥬우쇼마데 오네가이시마스', enPron: '투 디스 어드레스 플리즈' },
    { ko: '여기서 세워 주세요', en: 'Please stop here.', ja: 'ここで止めてください。', jaPron: '코코데 토메테 쿠다사이', enPron: '플리즈 스탑 히어' },
    { ko: '천천히 말해 주세요', en: 'Please speak slowly.', ja: 'ゆっくり話してください。', jaPron: '윳쿠리 하나시테 쿠다사이', enPron: '플리즈 스피크 슬로울리' },
    { ko: '다시 말해 주세요', en: 'Please say that again.', ja: 'もう一度言ってください。', jaPron: '모오 이치도 잇테 쿠다사이', enPron: '플리즈 세이 댓 어게인' },
    { ko: '몇 시에 열어요', en: 'What time do you open?', ja: '何時に開きますか？', jaPron: '난지니 아키마스카', enPron: '왓 타임 두 유 오픈' },
    { ko: '몇 시까지 해요', en: 'How late are you open?', ja: '何時まで営業していますか？', jaPron: '난지마데 에이교오 시테이마스카', enPron: '하우 레이트 아 유 오픈' },
    { ko: '오늘 문 닫았어요', en: 'Are you closed today?', ja: '今日は休みですか？', jaPron: '쿄오와 야스미데스카', enPron: '아 유 클로즈드 투데이' },
    { ko: '도와주세요', en: 'Please help me.', ja: '助けてください。', jaPron: '타스케테 쿠다사이', enPron: '플리즈 헬프 미' },
    { ko: '지갑을 잃어버렸어요', en: 'I lost my wallet.', ja: '財布をなくしました。', jaPron: '사이후오 나쿠시마시타', enPron: '아이 로스트 마이 월릿' },
    { ko: '경찰을 불러 주세요', en: 'Please call the police.', ja: '警察を呼んでください。', jaPron: '케이사츠오 욘데 쿠다사이', enPron: '플리즈 콜 더 폴리스' },
    { ko: '아파요 병원에 가고 싶어요', en: "I'm sick. I want to go to a hospital.", ja: '具合が悪いです。病院に行きたいです。', jaPron: '구아이 가 와루이데스. 뵤오인니 이키타이데스', enPron: '아임 식 아이 원트 투 고 투 어 하스피털' },
    { ko: '사진 좀 찍어 주세요', en: 'Could you take a picture?', ja: '写真を撮ってもらえますか？', jaPron: '샤신오 톳테 모라에마스카', enPron: '쿠드 유 테이크 어 픽처' },
    { ko: '와이파이 비밀번호가 뭐예요', en: "What's the Wi-Fi password?", ja: 'Wi-Fiのパスワードは何ですか？', jaPron: '와이파이노 파스와아도와 난데스카', enPron: '왓츠 더 와이파이 패스워드' },
    { ko: '잘 부탁드립니다', en: 'Nice to meet you.', ja: 'よろしくお願いします。', jaPron: '요로시쿠 오네가이시마스', enPron: '나이스 투 밋 유' },
    { ko: '맛있어요', en: "It's delicious.", ja: 'おいしいです。', jaPron: '오이시이데스', enPron: '잇츠 딜리셔스' },
    { ko: '안녕히 계세요', en: 'Goodbye.', ja: 'さようなら。', jaPron: '사요오나라', enPron: '굿바이' },
    { ko: '좋은 하루 보내세요', en: 'Have a nice day!', ja: '良い一日を！', jaPron: '요이 이치니치오', enPron: '해브 어 나이스 데이' },
    { ko: '화장실', en: 'Restroom', ja: 'トイレ', jaPron: '토이레', enPron: '레스트룸' },
    { ko: '공항', en: 'Airport', ja: '空港', jaPron: '쿠우코오', enPron: '에어포트' },
    { ko: '호텔', en: 'Hotel', ja: 'ホテル', jaPron: '호테루', enPron: '호텔' }
  ];

  /* ───────────────────────── 유틸 ───────────────────────── */
  function norm(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[.,!?;:'"“”‘’()\[\]{}。、！？「」『』・~…]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function dictRow(text, from) {
    const n = norm(text);
    if (!n) return null;
    for (let i = 0; i < DICT.length; i++) {
      const row = DICT[i];
      if (from === 'ko') { if (norm(row.ko) === n) return row; }
      else if (row[from] && norm(row[from]) === n) return row;
    }
    return null;
  }

  /* 내장 사전 조회 → { text, pron } | null (from: ko|en|ja, to: ko|en|ja) */
  function lookupDict(text, from, to) {
    if (!text || !to || from === to) return null;
    const row = dictRow(text, from);
    if (!row) return null;
    if (from === 'ko') {
      const out = row[to];
      if (!out) return null;
      return { text: out, pron: to === 'ja' ? (row.jaPron || '') : to === 'en' ? (row.enPron || '') : '' };
    }
    const out = to === 'ko' ? row.ko : row[to];
    if (!out) return null;
    const tail = to === 'ko' ? '.' : (to === 'en' ? '.' : '。');
    return {
      text: /[.!?。]$/.test(out) ? out : out + tail,
      pron: to === 'ja' ? (row.jaPron || '') : to === 'en' ? (row.enPron || '') : ''
    };
  }

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /* 발화(상대 언어 원문 + 한국어 번역)에서 의도를 점수화해 카테고리 id 반환 */
  function classify(text) {
    const lower = String(text || '').toLowerCase();
    if (!lower.trim()) return 'general';
    let best = 'general';
    let bestScore = 0;
    for (let c = 0; c < CATEGORIES.length; c++) {
      const cat = CATEGORIES[c];
      if (!cat.kw.length) continue;
      let score = 0;
      for (let k = 0; k < cat.kw.length; k++) {
        const raw = cat.kw[k].toLowerCase();
        let hit = false;
        if (/^[a-z0-9 .']+$/.test(raw)) {
          const re = new RegExp('(^|[^a-z0-9])' + escapeRe(raw) + '(?=$|[^a-z0-9])');
          hit = re.test(lower);
        } else {
          hit = lower.indexOf(raw) !== -1;
        }
        if (hit) score += Math.min(/^[a-z0-9 .']+$/.test(raw) ? raw.length : raw.length * 1.5, cat.cap);
      }
      if (score > bestScore) { bestScore = score; best = cat.id; }
    }
    return best;
  }

  function getCategory(id) {
    return CATEGORIES.find(function (c) { return c.id === id; }) || CATEGORIES[CATEGORIES.length - 1];
  }

  function getSuggestions(catId, pair) {
    const set = SUGGESTIONS[catId] || SUGGESTIONS.general;
    const list = set[pair] || set.en;
    return list.map(function (row) { return { text: row[0], ko: row[1], pron: row[2] }; });
  }

  const api = {
    CATEGORIES: CATEGORIES,
    SUGGESTIONS: SUGGESTIONS,
    SCENARIOS: SCENARIOS,
    DICT: DICT,
    classify: classify,
    getCategory: getCategory,
    getSuggestions: getSuggestions,
    lookupDict: lookupDict,
    dictRow: dictRow,
    norm: norm
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.TLTPhrases = api;
})(typeof window !== 'undefined' ? window : globalThis);
