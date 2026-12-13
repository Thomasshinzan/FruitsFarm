document.addEventListener('DOMContentLoaded', () => {
    const container = document.getElementById('puzzle-container');
    const orderListEl = document.getElementById('order-list');
    const stageEl = document.getElementById('stage');
    const movesEl = document.getElementById('moves');
    const scoreEl = document.getElementById('score');
    const highScoreEl = document.getElementById('high-score');
    
    const dialogOverlay = document.getElementById('dialog-overlay');
    const dialogTitle = document.getElementById('dialog-title');
    const dialogMessage = document.getElementById('dialog-message');
    const dialogButtons = document.getElementById('dialog-buttons');

    // ★ シャッフル用の要素を取得
    const shuffleBtn = document.getElementById('shuffle-btn');
    const shufflePointsEl = document.getElementById('shuffle-points');

    const baseMoves = 20;
    let remainingMoves = baseMoves;
    let isGameOver = false;

    let currentStage = 1;
    let currentScore = 0;
    let highScore = parseInt(localStorage.getItem('fruitsFarmHighScore')) || 0;

    let targetOrders = {};
    let harvested = {};
    
    let stageClearedTiles = 0;
    
    // ★ シャッフル管理用の変数
    let shufflePoints = 0;
    let tilesToNextShuffle = 0; // 次のシャッフルポイント獲得までのカウント（累計）

    // メタ進行：資金と果物の解禁（ゲームオーバーでも残る）
    const FRUITS = [
        { icon: '🍎', name: 'りんご', cost: 0 },
        { icon: '🍇', name: 'ぶどう', cost: 100 },
        { icon: '🍊', name: 'みかん', cost: 300 },
        { icon: '🍓', name: 'いちご', cost: 700 },
        { icon: '🍑', name: 'もも', cost: 1500 }
    ];
    let gold = 0;
    let unlockedFruits = 1; // 解禁済みの果物の種類数
    try {
        const meta = JSON.parse(localStorage.getItem('fruitsFarmMetaV1') || 'null');
        if (meta) { gold = meta.gold || 0; unlockedFruits = meta.unlocked || 1; }
    } catch (e) { /* 無視 */ }
    function saveMeta() {
        try { localStorage.setItem('fruitsFarmMetaV1', JSON.stringify({ gold, unlocked: unlockedFruits })); } catch (e) {}
    }
    // 盤面の構成比：果物合計 50%→60%→70%→85%→100%
    // 4種類目で葉っぱと置き換わり、5種類目で枝とも置き換わって果物のみになる
    function tileWeights() {
        const table = [
            { fruit: 50, leaf: 25, branch: 25 },
            { fruit: 60, leaf: 20, branch: 20 },
            { fruit: 70, leaf: 15, branch: 15 },
            { fruit: 85, leaf: 0, branch: 15 },
            { fruit: 100, leaf: 0, branch: 0 }
        ];
        const t = table[unlockedFruits - 1];
        const weights = [];
        for (let i = 0; i < unlockedFruits; i++) weights.push({ icon: FRUITS[i].icon, w: t.fruit / unlockedFruits });
        if (t.leaf > 0) weights.push({ icon: '🌿', w: t.leaf });
        if (t.branch > 0) weights.push({ icon: '🪵', w: t.branch });
        return weights;
    }
    const tileGenerator = () => {
        const weights = tileWeights();
        let r = Math.random() * 100;
        for (const { icon, w } of weights) { r -= w; if (r < 0) return icon; }
        return weights[0].icon;
    };

    const fruitColors = {
        '🍎': '#ffcdd2',
        '🍇': '#e1bee7',
        '🍊': '#ffe0b2',
        '🍓': '#ff8a80',
        '🍑': '#f8bbd0',
        '🌿': '#c8e6c9',
        '🪵': '#d7ccc8'
    };

    function applyTileColors() {
        const tiles = container.querySelectorAll('.tile');
        tiles.forEach(tile => {
            const fruit = tile.textContent;
            if (fruitColors[fruit]) {
                tile.style.backgroundColor = fruitColors[fruit];
            }
        });
    }

    function generateRandomOrders(stage) {
        const orderKindsCount = Math.min(3, unlockedFruits);
        const available = FRUITS.slice(0, unlockedFruits).map(f => f.icon);
        const shuffledTypes = [...available].sort(() => 0.5 - Math.random());
        const selectedTypes = shuffledTypes.slice(0, orderKindsCount);

        const total = 45 + (stage - 1) * 3;
        const base = 10;
        let rest = total - base * orderKindsCount;
        const amounts = selectedTypes.map(() => base);
        while (rest > 0) {
            const add = Math.min(rest, 1 + Math.floor(Math.random() * 5));
            amounts[Math.floor(Math.random() * orderKindsCount)] += add;
            rest -= add;
        }

        const newOrders = {};
        selectedTypes.forEach((fruit, index) => {
            newOrders[fruit] = amounts[index];
        });
        return newOrders;
    }

    function updateHighScore() {
        if (currentScore > highScore) {
            highScore = currentScore;
            localStorage.setItem('fruitsFarmHighScore', highScore);
        }
    }

    function saveGame() {
        try {
            localStorage.setItem('fruitsFarmSaveV1', JSON.stringify({
                stage: currentStage, score: currentScore, moves: remainingMoves,
                orders: targetOrders, harvested: harvested,
                shufflePoints: shufflePoints, tilesToNextShuffle: tilesToNextShuffle,
                stageClearedTiles: stageClearedTiles, board: puzzle.board
            }));
        } catch (e) { /* 保存失敗は無視 */ }
    }

    function updateUI() {
        stageEl.textContent = currentStage;
        movesEl.textContent = remainingMoves;
        scoreEl.textContent = currentScore;
        highScoreEl.textContent = highScore;
        document.getElementById('gold').textContent = gold;
        
        // ★ シャッフルポイントとボタンの活性/非活性を更新
        shufflePointsEl.textContent = shufflePoints;
        shuffleBtn.disabled = (shufflePoints <= 0 || isGameOver);
        
        orderListEl.innerHTML = '';
        for (const [fruit, target] of Object.entries(targetOrders)) {
            const current = harvested[fruit] || 0;
            const li = document.createElement('li');
            const isCompleted = current >= target;
            li.style.color = isCompleted ? 'green' : '#333';
            li.textContent = `${fruit} ${current} / ${target} ${isCompleted ? ' ✔️' : ''}`;
            orderListEl.appendChild(li);
        }
    }

    function showDialog(title, message, titleColor, buttons) {
        dialogTitle.textContent = title;
        dialogTitle.style.color = titleColor;
        dialogMessage.textContent = message;
        dialogButtons.innerHTML = '';
        
        buttons.forEach(btnInfo => {
            const btn = document.createElement('button');
            btn.className = 'dialog-btn' + (btnInfo.secondary ? ' secondary' : '');
            btn.textContent = btnInfo.text;
            
            btn.addEventListener('click', () => {
                dialogOverlay.classList.remove('active');
                if (btnInfo.onClick) btnInfo.onClick();
            });
            dialogButtons.appendChild(btn);
        });
        
        dialogOverlay.classList.add('active');
    }

    function checkGameStatus() {
        const allCompleted = Object.keys(targetOrders).every(fruit => {
            return (harvested[fruit] || 0) >= targetOrders[fruit];
        });

        if (allCompleted) {
            const clearBonus = Math.floor((stageClearedTiles * 10) * (1 + remainingMoves / 10));
            currentScore += clearBonus;
            const bonusGold = 30 + remainingMoves * 2;
            gold += bonusGold;
            saveMeta();
            
            updateHighScore();
            updateUI();
            puzzle.setDisabled(true);
            
            showDialog(
                `ステージ${currentStage} クリア！`,
                `クリアボーナス +${clearBonus}pt / +${bonusGold}G`,
                '#2e7d32',
                [
                    {
                        text: `ステージ${currentStage + 1}へ`,
                        onClick: () => {
                            currentStage++;
                            startStage();
                        }
                    }
                ]
            );
            return true;
        }

        if (remainingMoves <= 0) {
            isGameOver = true;
            localStorage.removeItem('fruitsFarmSaveV1');
            updateHighScore();
            updateUI();
            puzzle.setDisabled(true);
            
            showDialog(
                'ゲームオーバー',
                `最終スコア: ${currentScore} (到達: ステージ${currentStage})`,
                '#d32f2f',
                [
                    {
                        text: 'はじめからやり直す',
                        onClick: () => {
                            currentStage = 1;
                            currentScore = 0;
                            
                            // ★ ゲームオーバー時にシャッフル関連のカウントもリセットする
                            shufflePoints = 0;
                            tilesToNextShuffle = 0;
                            
                            startStage();
                        }
                    },
                    {
                        text: '終了',
                        secondary: true,
                        onClick: () => {}
                    }
                ]
            );
            return true;
        }

        return false;
    }

    const onMatchCallback = (type, count) => {
        if (isGameOver) return;

        if (targetOrders[type] !== undefined) {
            harvested[type] = (harvested[type] || 0) + count;
        }
        if (FRUITS.some(f => f.icon === type)) {
            gold += count; // 果物1個 = 1G
            saveMeta();
        }
        
        stageClearedTiles += count;

        // ★ シャッフルポイントの計算（累計50個ごとに1ポイント獲得）
        tilesToNextShuffle += count;
        if (tilesToNextShuffle >= 50) {
            const earnedPoints = Math.floor(tilesToNextShuffle / 50);
            shufflePoints += earnedPoints;
            tilesToNextShuffle %= 50; // 50で割った余りを次のカウントに持ち越す
        }

        const basePoint = count * 10;
        const comboBonus = count > 3 ? (count - 3) * 20 : 0; 
        currentScore += (basePoint + comboBonus);

        remainingMoves--;

        updateHighScore();
        updateUI();
        if (!checkGameStatus()) saveGame();
    };

    const puzzle = new MatchPuzzle(
        container,
        6,
        6,
        tileGenerator,
        onMatchCallback
    );

    // ★ シャッフルボタンを押した時の処理
    shuffleBtn.addEventListener('click', () => {
        if (shufflePoints > 0 && !isGameOver) {
            shufflePoints--;       // ポイントを1消費
            updateUI();            // 画面の数字を更新
            puzzle.shuffleBoard(); // パズルクラスのシャッフルメソッドを実行
            saveGame();
        }
    });

    const observer = new MutationObserver(() => {
        applyTileColors();
    });
    observer.observe(container, { childList: true, subtree: true });

    // 果樹園画面
    const orchardOverlay = document.getElementById('orchard-overlay');
    function renderOrchard() {
        document.getElementById('orchard-gold').textContent = gold;
        const list = document.getElementById('orchard-list');
        list.innerHTML = '';
        FRUITS.forEach((fruit, i) => {
            const row = document.createElement('div');
            row.className = 'orchard-row';
            const label = document.createElement('span');
            label.textContent = `${fruit.icon} ${fruit.name}`;
            row.appendChild(label);
            if (i < unlockedFruits) {
                const span = document.createElement('span');
                span.textContent = '栽培中 ✔️';
                span.style.color = 'green';
                row.appendChild(span);
            } else if (i === unlockedFruits) {
                const btn = document.createElement('button');
                btn.className = 'buy-btn';
                btn.textContent = `${fruit.cost}Gで植える`;
                btn.disabled = gold < fruit.cost;
                btn.addEventListener('click', () => {
                    if (gold < fruit.cost) return;
                    gold -= fruit.cost;
                    unlockedFruits++;
                    saveMeta();
                    renderOrchard();
                    updateUI();
                });
                row.appendChild(btn);
            } else {
                const span = document.createElement('span');
                span.textContent = '🔒';
                row.appendChild(span);
            }
            list.appendChild(row);
        });
        const comp = tileWeights().map(({ icon, w }) => `${icon}${Math.round(w)}%`).join(' ');
        document.getElementById('orchard-comp').textContent = `盤面の構成：${comp}（新しいタイルから反映）`;
    }
    document.getElementById('orchard-btn').addEventListener('click', () => {
        renderOrchard();
        orchardOverlay.classList.add('active');
    });
    document.getElementById('orchard-close').addEventListener('click', () => {
        orchardOverlay.classList.remove('active');
    });

    function startStage() {
        const currentStageMaxMoves = baseMoves + (currentStage - 1);
        remainingMoves = currentStageMaxMoves;
        stageClearedTiles = 0;
        isGameOver = false;
        
        targetOrders = generateRandomOrders(currentStage);
        harvested = {};
        for (const fruit of Object.keys(targetOrders)) {
            harvested[fruit] = 0;
        }

        puzzle.setDisabled(false);
        puzzle.init();
        updateUI();
        saveGame();
    }

    // オートセーブがあれば続きから再開
    let restored = false;
    try {
        const raw = localStorage.getItem('fruitsFarmSaveV1');
        if (raw) {
            const s = JSON.parse(raw);
            const orderFruitsOk = s.orders && Object.keys(s.orders).every(icon =>
                FRUITS.slice(0, unlockedFruits).some(f => f.icon === icon));
            if (s.board && s.orders && s.moves > 0 && orderFruitsOk) {
                currentStage = s.stage; currentScore = s.score; remainingMoves = s.moves;
                targetOrders = s.orders; harvested = s.harvested || {};
                shufflePoints = s.shufflePoints || 0;
                tilesToNextShuffle = s.tilesToNextShuffle || 0;
                stageClearedTiles = s.stageClearedTiles || 0;
                puzzle.board = s.board;
                puzzle.setDisabled(false);
                puzzle.render();
                updateUI();
                restored = true;
            }
        }
    } catch (e) { /* 壊れたセーブは無視 */ }
    if (!restored) startStage();
});
