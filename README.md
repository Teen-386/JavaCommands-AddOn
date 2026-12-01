# JE Commands Replica Addon (Minecraft Bedrock Edition)

Minecraft Java版限定の主要コマンド（`team`・`attribute`・`scoreboard`・`bossbar`・`data`）を、統合版（BE）の Script API と JSON UI を使って再現するアドオンです。

名前空間は **`je:`** に統一されており、チャット欄やコマンドブロックから Java版に近い構文で実行できます。

---

## 主な機能

- **`/je:team`**: チームの作成・削除、メンバー参加/離脱、チームカラー変更、フレンドリーファイア（味方への攻撃）ON/OFF制御
- **`/je:attribute`**: エンティティの属性値（体力・移動速度など）の取得および変更
- **`/je:java_scoreboard`**: Java版風の構文によるスコアボード操作、および **`dummy` 以外の自動カウント条件（`deathCount`, `killCount`, `health`, `level`, 採掘・アイテム使用数）** の再現
- **`/je:bossbar`**: カスタムボスバーの表示、HP1000基準の高精度ゲージ計算、**スコアボードとのリアルタイム自動連動（現在値・最大値）**、**全7色（紫・ピンク・青・赤・緑・黄・白）切り替え**、および **GUI管理画面**
- **`/je:data`**: エンティティデータ（`Health`, `Speed`, `NoAI`, `Pos`, `CustomName`, `Tags`）および仮想データ領域（`storage`）の読み書き
- **データ永続化**: チーム・ボスバー・クライテリア設定・ストレージの各種データはワールドデータ内に自動保存され、再起動後も維持されます。

---

## 動作環境・導入方法

### 対応バージョン
- Minecraft Bedrock Edition **1.21.0 以上**

### 導入手順
1. リポジトリから **ビヘイビアーパック（`JE_Commands_BP`）** と **リソースパック（`JE_Commands_RP`）** をダウンロード（または `.mcaddon` をインポート）します。
   - ※リソースパック（RP）はボスバーの7色切り替え用です。RPを入れない場合でも BP 単体で全コマンドが動作します（ボスバーはデフォルト色になります）。
2. 適用したいワールドの設定を開き、**「ビヘイビアーパック」** と **「リソースパック」** の両方を有効化します。
3. ワールド設定の **「実験的機能（Experiments）」** にある **「ベータAPI（Beta APIs）」** を **オン** にします。
4. ワールドを起動（または `/reload` を実行）し、チャット欄に **`java command読み込み完了`** と表示されれば導入完了です。

---

## コマンド一覧と使用例

### 1. `/je:team`（チーム管理）

| コマンド構文 | 説明 |
| :--- | :--- |
| `/je:team add <チーム名>` | 新しいチームを作成します |
| `/je:team remove <チーム名>` | 指定したチームを削除します |
| `/je:team join <チーム名> [プレイヤー名]` | プレイヤーをチームに参加させます（省略時は実行者） |
| `/je:team leave [プレイヤー名]` | プレイヤーをチームから離脱させます |
| `/je:team modify <チーム名> color <色>` | チームカラーを変更します（`red`, `blue`, `green`, `yellow`, `aqua`, `white`） |
| `/je:team modify <チーム名> friendlyFire <true/false>` | 同チーム間のダメージ有効/無効を設定します |
| `/je:team list` | 登録されているチーム一覧を表示します |

---

### 2. `/je:attribute`（属性操作）

| コマンド構文 | 説明 |
| :--- | :--- |
| `/je:attribute <ターゲット> <属性名> get` | 現在の属性値を取得します |
| `/je:attribute <ターゲット> <属性名> base set <数値>` | 属性の基準値を設定します |

**対応属性名例**: `max_health`, `movement_speed`
```mcfunction
/je:attribute @s max_health base set 10
/je:attribute @s movement_speed base set 0.2
```

---

### 3. `/je:java_scoreboard`（スコアボード操作・自動カウント対応）

| コマンド構文 | 説明 |
| :--- | :--- |
| `/je:java_scoreboard objectives add <オブジェクト名> [条件] [表示名]` | スコアボードオブジェクトを作成します（条件省略時は `dummy`） |
| `/je:java_scoreboard objectives remove <オブジェクト名>` | オブジェクトを削除します |
| `/je:java_scoreboard players set <対象> <オブジェクト名> <数値>` | スコアを指定値に設定します（仮想プレイヤー名対応） |
| `/je:java_scoreboard players add <対象> <オブジェクト名> <数値>` | スコアを加算します |
| `/je:java_scoreboard players remove <対象> <オブジェクト名> <数値>` | スコアを減算します |
| `/je:java_scoreboard players get <対象> <オブジェクト名>` | 現在のスコアを取得します |
| `/je:java_scoreboard players reset <対象> <オブジェクト名>` | スコアをリセットします |

**対応条件（Criteria）**:
- `dummy`（手動操作のみ）
- `deathCount`（死亡数）
- `playerKillCount`（プレイヤーキル数）
- `totalKillCount`（総キル数）
- `health`（現在の体力とリアルタイム同期）
- `level`（現在の経験値レベルとリアルタイム同期）
- `minecraft.mined:<ブロックID>`（指定ブロックの採掘数）
- `minecraft.used:<アイテムID>`（指定アイテムの使用数）

```mcfunction
/je:java_scoreboard objectives add kills playerKillCount キル数
/je:java_scoreboard objectives add my_hp health 体力
```

---

### 4. `/je:bossbar`（カスタムボスバー＆UI管理画面）
- **GUI管理画面を開く**: 引数なしで **`/je:bossbar`** を実行すると、フォーム画面からボスバーの新規作成・編集・削除ができます。

| コマンド構文 | 説明 |
| :--- | :--- |
| `/je:bossbar add <ID> [表示名]` | 新しいボスバーを作成します |
| `/je:bossbar remove <ID>` | ボスバーを削除します |
| `/je:bossbar list` | 作成済みのボスバー一覧を表示します |
| `/je:bossbar set <ID> name <表示名>` | ボスバーの表示名を変更します |
| `/je:bossbar set <ID> color <色>` | 色を変更します（`purple`, `pink`, `blue`, `red`, `green`, `yellow`, `white`） |
| `/je:bossbar set <ID> value <数値>` | 現在値を設定します |
| `/je:bossbar set <ID> max <数値>` | 最大値を設定します |
| `/je:bossbar set <ID> visible <true/false>` | 表示・非表示を切り替えます |
| `/je:bossbar set <ID> players <@a / プレイヤー名 / none>` | ボスバーを表示する対象を設定します |
| `/je:bossbar set <ID> link <オブジェクト:ターゲット>` | 指定スコアの値を**現在値**にリアルタイム自動連動させます（解除は `none`） |
| `/je:bossbar set <ID> max_link <オブジェクト:ターゲット>` | 指定スコアの値を**最大値**にリアルタイム自動連動させます（解除は `none`） |

---

### 5. `/je:data`（エンティティ・ストレージデータ操作）

| コマンド構文 | 説明 |
| :--- | :--- |
| `/je:data get entity <ターゲット> [パス]` | エンティティのデータを取得します |
| `/je:data modify entity <ターゲット> <パス> set value <値>` | エンティティのデータを書き換えます |
| `/je:data remove entity <ターゲット> <パス>` | 指定したデータ（`CustomName`, `NoAI`）をリセットします |
| `/je:data get storage <ストレージID> [キー]` | 仮想ストレージのデータを取得します |
| `/je:data modify storage <ストレージID> <キー> set value <値>` | 仮想ストレージにデータを保存します |
| `/je:data remove storage <ストレージID> [キー]` | 仮想ストレージのデータを削除します |

**対応パス（`entity`）**: `Health`（体力）, `Speed`（移動速度）, `NoAI`（`1`でAI・重力・移動を完全停止 / `0`で解除）, `Pos`（`[x,y,z]`）, `CustomName`, `Tags`（`append` / `remove`）

```mcfunction
/je:data modify entity @e[type=zombie] NoAI set value 1
/je:data modify entity @s Speed set value 0.25
/je:data modify storage my_map:flag clear set value true
```

---

## Disclaimer & Credits

### AI Assistance
- 本アドオンのコード（JavaScript / JSON）の設計・作成には **Google AI** を活用しています。
- テクスチャ（ボスバー画像7色）および最終的な構成・調整は制作者が独自に作成・検証しています。

### Unofficial Notice
- **NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.**
- 本アドオンは個人制作による非公式のファンメイドコンテンツであり、Mojang Studios および Microsoft とは一切関係ありません。

### License & Terms of Use
- Copyright (c) 2026 [かど / Teen-386]. All Rights Reserved.
- ワールドへの導入・配布ワールドへの組み込み・動画や配信での利用は自由です。
- **自作発言、およびアドオン単体・改変データの無断再配布（二次配布）は禁止**とします。詳細は [LICENSE](LICENSE) をご確認ください。
