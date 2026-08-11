// ========================================
// 選手データ
// ========================================


// 選手一覧を取得
function getPlayers() {

    const savedPlayers =
        localStorage.getItem("players");


    if (!savedPlayers) {

        return [];

    }


    return JSON.parse(savedPlayers);

}


// ========================================
// 選手を登録
// ========================================

function addPlayer() {

    // 名前
    const name =
        document.getElementById(
            "playerName"
        ).value.trim();


    // 学年
    const grade =
        document.getElementById(
            "playerGrade"
        ).value;


    // 名前チェック
    if (name === "") {

        alert("名前を入力してください");

        return;

    }


    // 学年チェック
    if (grade === "") {

        alert("学年を選択してください");

        return;

    }


    // 現在の選手を取得
    const players =
        getPlayers();


    // 新しい選手
    const player = {

        id: Date.now(),

        name: name,

        grade: grade

    };


    // 追加
    players.push(player);


    // 保存
    localStorage.setItem(
        "players",
        JSON.stringify(players)
    );


    // 入力欄を空にする
    document.getElementById(
        "playerName"
    ).value = "";


    document.getElementById(
        "playerGrade"
    ).value = "";


    // 一覧を更新
    displayPlayers();


    alert(
        name + " さんを登録しました"
    );

}

// ========================================
// 選手一覧を表示
// ========================================

function displayPlayers() {

    const playerList =
        document.getElementById(
            "playerList"
        );


    // 選手一覧がないページなら終了
    if (!playerList) {

        return;

    }


    // 選手データ
    const players =
        getPlayers();


    // 練習記録
    const savedPractices =
        localStorage.getItem(
            "practices"
        );


    let practices = [];


    if (savedPractices) {

        practices =
            JSON.parse(
                savedPractices
            );

    }


    // 一覧を空にする
    playerList.innerHTML = "";


    // 選手がいない場合
    if (players.length === 0) {

        playerList.innerHTML = `

            <div class="empty-message">

                まだ選手が登録されていません。

            </div>

        `;

        return;

    }


    // ====================================
    // 選手を1人ずつ表示
    // ====================================

    players.forEach(
        function(player) {


            // ----------------------------
            // 参加回数
            // ----------------------------

            let participationCount = 0;


            practices.forEach(
                function(practice) {

                    if (
                        practice.playerIds.includes(
                            player.id
                        )
                    ) {

                        participationCount++;

                    }

                }
            );


            // ----------------------------
            // 選手カード
            // ----------------------------

            const card =
                document.createElement(
                    "div"
                );


            card.className =
                "player-card";


            card.style.cursor =
                "pointer";


            // カードを押したら詳細へ
            card.onclick =
                function() {

                    window.location.href =
                        "player-detail.html?id="
                        + player.id;

                };


            card.innerHTML = `

                <div class="player-icon">

                    🏀

                </div>


                <div class="player-info">

                    <strong>

                        ${player.name}

                    </strong>


                    <small>

                        ${player.grade}

                    </small>


                    <small>

                        参加回数：

                        <b>
                            ${participationCount}回
                        </b>

                    </small>

                </div>


                <span
                    class="player-arrow"
                >

                    　　　　　　　　　　　　　

                </span>


                <button
                    onclick="event.stopPropagation(); deletePlayer(${player.id})"
                    style="
                        margin-left:8px;
                        border:none;
                        background:none;
                        font-size:20px;
                        cursor:pointer;
                    "
                >

                    🗑️

                </button>

            `;


            playerList.appendChild(
                card
            );

        }
    );

}


// ========================================
// 選手を削除
// ========================================

function deletePlayer(id) {

    const players =
        getPlayers();


    const player =
        players.find(function(player) {

            return player.id === id;

        });


    if (!player) {

        return;

    }


    const result =
        confirm(
            player.name +
            " さんを削除しますか？"
        );


    if (!result) {

        return;

    }


    const newPlayers =
        players.filter(function(player) {

            return player.id !== id;

        });


    localStorage.setItem(
        "players",
        JSON.stringify(newPlayers)
    );


    displayPlayers();

}


// ========================================
// ホームに戻る
// ========================================

function goHome() {

    window.location.href =
        "index.html";

}


// ========================================
// 練習記録画面
// ========================================

function loadPracticePage() {

    // 日付欄が存在するか確認
    const dateInput =
        document.getElementById(
            "practiceDate"
        );


    if (!dateInput) {

        return;

    }


    // 今日の日付
    const today =
        new Date();


    const year =
        today.getFullYear();


    const month =
        String(
            today.getMonth() + 1
        ).padStart(2, "0");


    const day =
        String(
            today.getDate()
        ).padStart(2, "0");


    dateInput.value =
        `${year}-${month}-${day}`;


    // 選手を取得
    const players =
        getPlayers();


    const playerList =
        document.getElementById(
            "practicePlayerList"
        );


    playerList.innerHTML = "";


    // 選手がいない場合
    if (players.length === 0) {

        playerList.innerHTML = `

            <div class="empty-message">

                選手が登録されていません。

                <br>

                先に選手を登録してください。

            </div>

        `;

        return;

    }


    // 選手を表示
    players.forEach(function(player) {


        const div =
            document.createElement(
                "label"
            );


        div.className =
            "practice-player";


        div.innerHTML = `

            <input
                type="checkbox"
                class="practice-player-checkbox"
                value="${player.id}"
            >


            <div>

                <div class="practice-player-name">

                    ${player.name}

                </div>


                <div class="practice-player-grade">

                    ${player.grade}

                </div>

            </div>

        `;


        playerList.appendChild(div);

    });

}


// ========================================
// 練習記録を保存
// ========================================

function savePractice() {

    const date =
        document.getElementById(
            "practiceDate"
        ).value;


    // 練習メニュー
    const menuCheckboxes =
        document.querySelectorAll(
            '.menu-grid input[type="checkbox"]'
        );


    const menus = [];


    menuCheckboxes.forEach(
        function(checkbox) {

            if (checkbox.checked) {

                menus.push(
                    checkbox.value
                );

            }

        }
    );


    // 参加メンバー
    const playerCheckboxes =
        document.querySelectorAll(
            ".practice-player-checkbox"
        );


    const playerIds = [];


    playerCheckboxes.forEach(
        function(checkbox) {

            if (checkbox.checked) {

                playerIds.push(
                    Number(
                        checkbox.value
                    )
                );

            }

        }
    );


    // 日付チェック
    if (date === "") {

        alert(
            "練習日を入力してください"
        );

        return;

    }


    // メニュー
    if (menus.length === 0) {

        alert(
            "練習メニューを1つ以上選択してください"
        );

        return;

    }


    // メンバー
    if (playerIds.length === 0) {

        alert(
            "参加メンバーを1人以上選択してください"
        );

        return;

    }


    // 練習記録
    const practice = {

        id: Date.now(),

        date: date,

        menus: menus,

        playerIds: playerIds

    };


    // 既存の練習記録
    const savedPractices =
        localStorage.getItem(
            "practices"
        );


    let practices = [];


    if (savedPractices) {

        practices =
            JSON.parse(
                savedPractices
            );

    }


    // 追加
    practices.push(
        practice
    );


    // 保存
    localStorage.setItem(
        "practices",
        JSON.stringify(
            practices
        )
    );


    alert(
        "練習記録を保存しました！"
    );


    // ホームへ
    window.location.href =
        "index.html";

}


// ========================================
// 練習履歴
// ========================================

function loadPracticeHistory() {

    // 表示場所
    const history =
        document.getElementById(
            "practiceHistory"
        );


    // 履歴画面ではない場合
    if (!history) {

        return;

    }


    // 練習記録を取得
    const savedPractices =
        localStorage.getItem(
            "practices"
        );


    // 練習記録がない
    if (!savedPractices) {

        history.innerHTML = `

            <div class="no-history">

                まだ練習記録がありません。

                <br><br>

                「練習を記録する」から
                練習を登録してください。

            </div>

        `;

        return;

    }


    // JSON → JavaScript
    const practices =
        JSON.parse(
            savedPractices
        );


    // 選手データ
    const players =
        getPlayers();


    history.innerHTML = "";


    // 新しい順に並べる
    practices.sort(
        function(a, b) {

            return b.date.localeCompare(
                a.date
            );

        }
    );


    // 練習記録を1件ずつ表示
    practices.forEach(
        function(practice) {


            // ----------------------------
            // 参加メンバーを取得
            // ----------------------------

            const practicePlayers =
                players.filter(
                    function(player) {

                        return practice.playerIds.includes(
                            player.id
                        );

                    }
                );


            // ----------------------------
            // 参加者の名前
            // ----------------------------

            let playerNames = "";


            practicePlayers.forEach(
                function(player) {

                    if (playerNames !== "") {

                        playerNames += "、";

                    }

                    playerNames +=
                        player.name;

                }
            );


            // ----------------------------
            // メニュー
            // ----------------------------

            let menuHtml = "";


            practice.menus.forEach(
                function(menu) {

                    menuHtml += `

                        <span class="practice-menu-tag">

                            ${menu}

                        </span>

                    `;

                }
            );


            // ----------------------------
            // カード作成
            // ----------------------------

            const card =
                document.createElement(
                    "div"
                );


            card.className =
                "practice-history-card";


            card.innerHTML = `

                <div
                    class="practice-history-date"
                >

                    📅 ${formatDate(
                        practice.date
                    )}

                </div>


                <div
                    class="practice-history-members"
                >

                    👥
                    参加人数：
                    ${practicePlayers.length}人

                </div>


                <div
                    class="practice-history-menus"
                >

                    ${menuHtml}

                </div>


                <div
                    class="practice-history-player-list"
                >

                    参加：
                    ${playerNames}

                </div>

            `;


            history.appendChild(card);

        }
    );

}


// ========================================
// 日付表示を日本式にする
// ========================================

function formatDate(dateString) {

    const parts =
        dateString.split("-");


    if (parts.length !== 3) {

        return dateString;

    }


    return (

        Number(parts[0]) +
        "年" +

        Number(parts[1]) +
        "月" +

        Number(parts[2]) +
        "日"

    );

}


// ========================================
// 選手詳細画面
// ========================================

function loadPlayerDetail() {

    const detail =
        document.getElementById(
            "playerDetail"
        );


    // 詳細画面ではない場合
    if (!detail) {

        return;

    }


    // URLから選手IDを取得
    const params =
        new URLSearchParams(
            window.location.search
        );


    const playerId =
        Number(
            params.get("id")
        );


    // 選手データ
    const players =
        getPlayers();


    // 該当する選手を探す
    const player =
        players.find(
            function(player) {

                return player.id === playerId;

            }
        );


    // 選手が見つからない場合
    if (!player) {

        detail.innerHTML = `

            <div class="empty-message">

                選手が見つかりません。

            </div>

        `;

        return;

    }


    // ====================================
    // 練習記録
    // ====================================

    const savedPractices =
        localStorage.getItem(
            "practices"
        );


    let practices = [];


    if (savedPractices) {

        practices =
            JSON.parse(
                savedPractices
            );

    }


    // この選手が参加した練習だけ取得
    const playerPractices =
        practices.filter(
            function(practice) {

                return practice.playerIds.includes(
                    player.id
                );

            }
        );


    // 新しい順
    playerPractices.sort(
        function(a, b) {

            return b.date.localeCompare(
                a.date
            );

        }
    );


    // ====================================
    // 選手情報
    // ====================================

    detail.innerHTML = `

        <div class="detail-player-icon">

            🏀

        </div>


        <div class="detail-player-info">

            <h2>

                ${player.name}

            </h2>


            <p>

                ${player.grade}

            </p>

        </div>


        <div class="detail-stat">

            <span>
                参加回数
            </span>

            <strong>
                ${playerPractices.length}回
            </strong>

        </div>

    `;


    // ====================================
    // 課題を表示
    // ====================================

    displayTasks(player.id);


    // ====================================
    // 最近の練習
    // ====================================

    displayRecentPractices(
        playerPractices
    );

}


// ========================================
// 課題を取得
// ========================================

function getTasks() {

    const savedTasks =
        localStorage.getItem(
            "playerTasks"
        );


    if (!savedTasks) {

        return {};

    }


    return JSON.parse(
        savedTasks
    );

}


// ========================================
// 課題を表示
// ========================================

function displayTasks(playerId) {

    const taskList =
        document.getElementById(
            "taskList"
        );


    if (!taskList) {

        return;

    }


    const allTasks =
        getTasks();


    const tasks =
        allTasks[playerId] || [];


    taskList.innerHTML = "";


    // 課題がない
    if (tasks.length === 0) {

        taskList.innerHTML = `

            <div class="no-task">

                現在、登録されている課題はありません。

            </div>

        `;

        return;

    }


    // 課題を表示
    tasks.forEach(
        function(task, index) {


            const div =
                document.createElement(
                    "div"
                );


            div.className =
                "task-card";


            div.innerHTML = `

                <div class="task-text">

                    🎯 ${task}

                </div>


                <button
                    onclick="deleteTask(${playerId}, ${index})"
                    class="task-delete-button"
                >

                    🗑️

                </button>

            `;


            taskList.appendChild(
                div
            );

        }
    );

}


// ========================================
// 課題を追加
// ========================================

function addTask() {

    const input =
        document.getElementById(
            "taskInput"
        );


    const task =
        input.value.trim();


    // 空欄チェック
    if (task === "") {

        alert(
            "課題を入力してください"
        );

        return;

    }


    // URLから選手ID
    const params =
        new URLSearchParams(
            window.location.search
        );


    const playerId =
        Number(
            params.get("id")
        );


    // 既存の課題
    const allTasks =
        getTasks();


    // その選手の課題がなければ作る
    if (!allTasks[playerId]) {

        allTasks[playerId] = [];

    }


    // 課題追加
    allTasks[playerId].push(
        task
    );


    // 保存
    localStorage.setItem(
        "playerTasks",
        JSON.stringify(
            allTasks
        )
    );


    // 入力欄を空にする
    input.value = "";


    // 表示更新
    displayTasks(
        playerId
    );

}


// ========================================
// 課題を削除
// ========================================

function deleteTask(
    playerId,
    taskIndex
) {

    const allTasks =
        getTasks();


    if (!allTasks[playerId]) {

        return;

    }


    const result =
        confirm(
            "この課題を削除しますか？"
        );


    if (!result) {

        return;

    }


    allTasks[playerId].splice(
        taskIndex,
        1
    );


    localStorage.setItem(
        "playerTasks",
        JSON.stringify(
            allTasks
        )
    );


    displayTasks(
        playerId
    );

}


// ========================================
// 最近の練習
// ========================================

function displayRecentPractices(
    practices
) {

    const list =
        document.getElementById(
            "recentPracticeList"
        );


    if (!list) {

        return;

    }


    list.innerHTML = "";


    // 練習がない
    if (practices.length === 0) {

        list.innerHTML = `

            <div class="no-task">

                まだ練習記録がありません。

            </div>

        `;

        return;

    }


    // 最新5件だけ表示
    const recentPractices =
        practices.slice(
            0,
            5
        );


    recentPractices.forEach(
        function(practice) {


            const div =
                document.createElement(
                    "div"
                );


            div.className =
                "recent-practice-card";


            div.innerHTML = `

                <strong>

                    📅 ${formatDate(
                        practice.date
                    )}

                </strong>


                <div class="recent-menu-list">

                    ${practice.menus.join(
                        " ・ "
                    )}

                </div>

            `;


            list.appendChild(
                div
            );

        }
    );

}

// ========================================
// 練習メニュー
// ========================================


// 固定メニュー
const defaultPracticeMenus = [

    "ジャンプ4種類",

    "サイドキック",

    "スライドステップ",

    "ディフェンスドリル",

    "シュートフォーム",

];


// ========================================
// 自作メニュー取得
// ========================================

function getCustomPracticeMenus() {

    const savedMenus =
        localStorage.getItem(
            "practiceMenus"
        );


    if (!savedMenus) {

        return [];

    }


    return JSON.parse(
        savedMenus
    );

}


// ========================================
// 全メニュー取得
// ========================================

function getAllPracticeMenus() {

    const customMenus =
        getCustomPracticeMenus();


    return [
        ...defaultPracticeMenus,
        ...customMenus
    ];

}


// ========================================
// メニュー管理画面
// ========================================

function loadMenuManagement() {

    const fixedList =
        document.getElementById(
            "fixedMenuList"
        );


    const customList =
        document.getElementById(
            "customMenuList"
        );


    // メニュー管理画面ではない場合
    if (!fixedList || !customList) {

        return;

    }


    // ------------------------------------
    // 固定メニュー
    // ------------------------------------

    fixedList.innerHTML = "";


    defaultPracticeMenus.forEach(
        function(menu) {

            const div =
                document.createElement(
                    "div"
                );


            div.className =
                "menu-management-card";


            div.innerHTML = `

                <div class="menu-management-name">

                    🏀 ${menu}

                </div>


                <span class="fixed-label">

                    固定

                </span>

            `;


            fixedList.appendChild(
                div
            );

        }
    );


    // ------------------------------------
    // 自作メニュー
    // ------------------------------------

    const customMenus =
        getCustomPracticeMenus();


    customList.innerHTML = "";


    if (customMenus.length === 0) {

        customList.innerHTML = `

            <div class="no-custom-menu">

                まだ自作メニューがありません。

                <br>

                上から追加してください。

            </div>

        `;

        return;

    }


    customMenus.forEach(
        function(menu, index) {

            const div =
                document.createElement(
                    "div"
                );


            div.className =
                "menu-management-card";


            div.innerHTML = `

                <div class="menu-management-name">

                    🏀 ${menu}

                </div>


                <div class="menu-management-buttons">

                    <button
                        onclick="editPracticeMenu(${index})"
                        class="menu-edit-button"
                    >

                        編集

                    </button>


                    <button
                        onclick="deletePracticeMenu(${index})"
                        class="menu-delete-button"
                    >

                        削除

                    </button>

                </div>

            `;


            customList.appendChild(
                div
            );

        }
    );

}


// ========================================
// メニュー追加
// ========================================

function addPracticeMenu() {

    const input =
        document.getElementById(
            "menuName"
        );


    const menuName =
        input.value.trim();


    // 空欄
    if (menuName === "") {

        alert(
            "メニュー名を入力してください"
        );

        return;

    }


    // 既存メニュー
    const allMenus =
        getAllPracticeMenus();


    // 同じ名前があるか
    const exists =
        allMenus.some(
            function(menu) {

                return menu === menuName;

            }
        );


    if (exists) {

        alert(
            "同じ名前のメニューがすでにあります"
        );

        return;

    }


    // 自作メニュー
    const customMenus =
        getCustomPracticeMenus();


    customMenus.push(
        menuName
    );


    // 保存
    localStorage.setItem(
        "practiceMenus",
        JSON.stringify(
            customMenus
        )
    );


    // 入力欄を空にする
    input.value = "";


    // 画面更新
    loadMenuManagement();


    alert(
        "「" +
        menuName +
        "」を追加しました"
    );

}


// ========================================
// メニュー編集
// ========================================

function editPracticeMenu(index) {

    const customMenus =
        getCustomPracticeMenus();


    const oldName =
        customMenus[index];


    const newName =
        prompt(
            "メニュー名を変更してください",
            oldName
        );


    // キャンセル
    if (newName === null) {

        return;

    }


    const trimmedName =
        newName.trim();


    // 空欄
    if (trimmedName === "") {

        alert(
            "メニュー名を入力してください"
        );

        return;

    }


    // 同名チェック
    const allMenus =
        getAllPracticeMenus();


    const duplicate =
        allMenus.some(
            function(menu, menuIndex) {

                // 現在編集中のメニューは除外
                if (
                    menuIndex ===
                    defaultPracticeMenus.length +
                    index
                ) {

                    return false;

                }


                return menu === trimmedName;

            }
        );


    if (duplicate) {

        alert(
            "同じ名前のメニューがすでにあります"
        );

        return;

    }


    // 名前変更
    customMenus[index] =
        trimmedName;


    // 保存
    localStorage.setItem(
        "practiceMenus",
        JSON.stringify(
            customMenus
        )
    );


    // 更新
    loadMenuManagement();

}


// ========================================
// メニュー削除
// ========================================

function deletePracticeMenu(index) {

    const customMenus =
        getCustomPracticeMenus();


    const menuName =
        customMenus[index];


    const result =
        confirm(
            "「" +
            menuName +
            "」を削除しますか？"
        );


    if (!result) {

        return;

    }


    customMenus.splice(
        index,
        1
    );


    localStorage.setItem(
        "practiceMenus",
        JSON.stringify(
            customMenus
        )
    );


    loadMenuManagement();

}

// ========================================
// 練習記録画面のメニュー表示
// ========================================

function loadPracticeMenus() {

    const menuList =
        document.getElementById(
            "practiceMenuList"
        );


    // 練習記録画面ではない場合
    if (!menuList) {

        return;

    }


    const menus =
        getAllPracticeMenus();


    menuList.innerHTML = "";


    menus.forEach(
        function(menu) {

            const label =
                document.createElement(
                    "label"
                );


            label.className =
                "check-item";


            label.innerHTML = `

                <input
                    type="checkbox"
                    value="${menu}"
                >

                <span>
                    ${menu}
                </span>

            `;


            menuList.appendChild(
                label
            );

        }
    );

}