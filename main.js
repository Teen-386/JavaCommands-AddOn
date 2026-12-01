import { world, system, CommandPermissionLevel, CustomCommandParamType } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";

// ==========================================
// 1. データ管理用ストレージ & 永続化
// ==========================================
const teams = new Map();
const bossbars = new Map();
const dataStorage = new Map();
const noAiEntities = new Map();
const scoreCriteria = new Map(); // objName -> criteria (例: "deathCount", "health")

function saveData() {
    const teamData = Array.from(teams.entries()).map(([k, v]) => [k, { ...v, members: Array.from(v.members) }]);
    world.setDynamicProperty("je_teams", JSON.stringify(teamData));
    world.setDynamicProperty("je_bossbars", JSON.stringify(Array.from(bossbars.entries())));
    world.setDynamicProperty("je_storage", JSON.stringify(Array.from(dataStorage.entries())));
}

function loadData() {
    try {
        const tRaw = world.getDynamicProperty("je_teams");
        if (tRaw) {
            for (const [k, v] of JSON.parse(tRaw)) teams.set(k, { ...v, members: new Set(v.members) });
        }
        const bRaw = world.getDynamicProperty("je_bossbars");
        if (bRaw) {
            for (const [k, v] of JSON.parse(bRaw)) bossbars.set(k, v);
        }
        const sRaw = world.getDynamicProperty("je_storage");
        if (sRaw) {
            for (const [k, v] of JSON.parse(sRaw)) dataStorage.set(k, v);
        }
    } catch (e) {
        console.warn("JE_Commands: データ読み込みエラー", e);
    }
}

world.afterEvents.worldLoad.subscribe(() => {
    loadData();
    system.runTimeout(() => {
        for (const player of world.getAllPlayers()) {
            player.sendMessage("§ajava command読み込み完了");
        }
    }, 10);
});

// ==========================================
// 2. カスタムコマンド登録
// ==========================================
system.beforeEvents.startup.subscribe((ev) => {
    const registry = ev.customCommandRegistry;

    // /je:team
    registry.registerCommand({
        name: "je:team",
        description: "Java版のteamコマンドを再現します",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        mandatoryParameters: [
            { name: "action", type: CustomCommandParamType.String }
        ],
        optionalParameters: [
            { name: "teamName", type: CustomCommandParamType.String },
            { name: "option", type: CustomCommandParamType.String },
            { name: "value", type: CustomCommandParamType.String }
        ]
    }, (origin, action, teamName, option, value) => {
        system.run(() => handleTeamCommand(origin, action, teamName, option, value));
        return { status: 0 };
    });

    // /je:attribute
    registry.registerCommand({
        name: "je:attribute",
        description: "Java版のattributeコマンドを再現します",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        mandatoryParameters: [
            { name: "target", type: CustomCommandParamType.EntitySelector },
            { name: "attribute", type: CustomCommandParamType.String },
            { name: "action", type: CustomCommandParamType.String }
        ],
        optionalParameters: [
            { name: "subAction", type: CustomCommandParamType.String },
            { name: "value", type: CustomCommandParamType.Float }
        ]
    }, (origin, target, attribute, action, subAction, value) => {
        system.run(() => handleAttributeCommand(origin, target, attribute, action, subAction, value));
        return { status: 0 };
    });

     // /je:java_scoreboard（クライテリア対応）
    registry.registerCommand({
        name: "je:java_scoreboard",
        description: "Java版風のスコアボード操作（dummy, deathCount, killCount, health等対応）",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        mandatoryParameters: [
            { name: "category", type: CustomCommandParamType.String },
            { name: "action", type: CustomCommandParamType.String }
        ],
        optionalParameters: [
            { name: "target", type: CustomCommandParamType.String },
            { name: "arg1", type: CustomCommandParamType.String }, // objectives時はcriteria、players時はobjective
            { name: "arg2", type: CustomCommandParamType.String }  // objectives時は表示名、players時は数値
        ]
    }, (origin, category, action, target, arg1, arg2) => {
        system.run(() => handleScoreboardCommand(origin, category, action, target, arg1, arg2));
        return { status: 0 };
    });

    // /je:bossbar（引数なしでUI管理画面）
    registry.registerCommand({
        name: "je:bossbar",
        description: "Java版のbossbarコマンド＆UI管理画面",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        mandatoryParameters: [],
        optionalParameters: [
            { name: "action", type: CustomCommandParamType.String },
            { name: "id", type: CustomCommandParamType.String },
            { name: "subAction", type: CustomCommandParamType.String },
            { name: "value", type: CustomCommandParamType.String }
        ]
    }, (origin, action, id, subAction, value) => {
        system.run(() => {
            if (!action && origin.sourceEntity?.typeId === "minecraft:player") {
                openBossbarUI(origin.sourceEntity);
            } else {
                handleBossbarCommand(origin, action, id, subAction, value);
            }
        });
        return { status: 0 };
    });

    // /je:data（get / modify / remove）
    registry.registerCommand({
        name: "je:data",
        description: "Java版のdataコマンドを再現（Health, Speed, NoAI, Pos, Tags, storage対応）",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        mandatoryParameters: [
            { name: "action", type: CustomCommandParamType.String },
            { name: "targetType", type: CustomCommandParamType.String },
            { name: "target", type: CustomCommandParamType.String }
        ],
        optionalParameters: [
            { name: "path", type: CustomCommandParamType.String },
            { name: "subAction", type: CustomCommandParamType.String },
            { name: "mode", type: CustomCommandParamType.String },
            { name: "value", type: CustomCommandParamType.String }
        ]
    }, (origin, action, targetType, target, path, subAction, mode, value) => {
        system.run(() => handleDataCommand(origin, action, targetType, target, path, subAction, mode, value));
        return { status: 0 };
    });
});
// ==========================================
// 3. /je:team 実装 & フレンドリーファイア制御
// ==========================================
function handleTeamCommand(origin, action, teamName, option, value) {
    const send = (msg) => origin.sourceEntity?.sendMessage?.(msg);

    switch (action) {
        case "add":
            if (!teamName) return send("§cチーム名を指定してください");
            if (teams.has(teamName)) return send(`§cチーム '${teamName}' は既に存在します`);
            teams.set(teamName, { color: "§f", friendlyFire: true, members: new Set() });
            saveData();
            send(`チーム [${teamName}] を作成しました`);
            break;

        case "remove":
            if (!teams.has(teamName)) return send(`§cチーム '${teamName}' が見つかりません`);
            teams.delete(teamName);
            saveData();
            send(`チーム [${teamName}] を削除しました`);
            break;

        case "join": {
            const team = teams.get(teamName);
            if (!team) return send(`§cチーム '${teamName}' が見つかりません`);
            const targetPlayer = option ? world.getAllPlayers().find(p => p.name === option) : origin.sourceEntity;
            if (!targetPlayer) return send("§c対象プレイヤーが見つかりません");
            for (const t of teams.values()) t.members.delete(targetPlayer.name);
            team.members.add(targetPlayer.name);
            targetPlayer.nameTag = `${team.color}${targetPlayer.name}§r`;
            saveData();
            send(`${targetPlayer.name} がチーム [${teamName}] に参加しました`);
            break;
        }

        case "leave": {
            const targetPlayer = teamName ? world.getAllPlayers().find(p => p.name === teamName) : origin.sourceEntity;
            if (!targetPlayer) return send("§c対象プレイヤーが見つかりません");
            for (const t of teams.values()) t.members.delete(targetPlayer.name);
            targetPlayer.nameTag = targetPlayer.name;
            saveData();
            send(`${targetPlayer.name} がチームから離脱しました`);
            break;
        }

        case "modify": {
            const team = teams.get(teamName);
            if (!team) return send(`§cチーム '${teamName}' が見つかりません`);
            if (option === "friendlyFire") {
                team.friendlyFire = (value === "true");
                saveData();
                send(`チーム [${teamName}] のフレンドリーファイアを ${team.friendlyFire} に設定しました`);
            } else if (option === "color") {
                const colorMap = { red: "§c", blue: "§9", green: "§a", yellow: "§e", white: "§f", aqua: "§b" };
                team.color = colorMap[value] || "§f";
                for (const pName of team.members) {
                    const p = world.getAllPlayers().find(pl => pl.name === pName);
                    if (p) p.nameTag = `${team.color}${p.name}§r`;
                }
                saveData();
                send(`チーム [${teamName}] の色を ${value} に変更しました`);
            }
            break;
        }

        case "list":
            send(`登録チーム一覧: ${Array.from(teams.keys()).join(", ") || "なし"}`);
            break;
    }
}

world.beforeEvents.entityHurt.subscribe((ev) => {
    const victim = ev.hurtEntity;
    const attacker = ev.damageSource.damagingEntity;
    if (victim?.typeId === "minecraft:player" && attacker?.typeId === "minecraft:player") {
        for (const team of teams.values()) {
            if (!team.friendlyFire && team.members.has(victim.name) && team.members.has(attacker.name)) {
                ev.cancel = true;
                break;
            }
        }
    }
});

// ==========================================
// 4. /je:attribute 実装
// ==========================================
function handleAttributeCommand(origin, targets, attribute, action, subAction, value) {
    const send = (msg) => origin.sourceEntity?.sendMessage?.(msg);
    const compMap = {
        "max_health": "minecraft:health",
        "minecraft:generic.max_health": "minecraft:health",
        "movement_speed": "minecraft:movement",
        "minecraft:generic.movement_speed": "minecraft:movement"
    };
    const compId = compMap[attribute] || attribute;

    for (const entity of targets) {
        const comp = entity.getComponent(compId);
        if (!comp) {
            send(`§cエンティティは属性 '${attribute}' を持っていません`);
            continue;
        }
        if (action === "get" || (action === "base" && subAction === "get")) {
            const val = comp.effectiveMax ?? comp.currentValue ?? comp.defaultValue;
            send(`${entity.nameTag || entity.typeId} の ${attribute}: ${val}`);
        } else if (action === "base" && subAction === "set" && typeof value === "number") {
            if (compId === "minecraft:health") {
                comp.setCurrentValue(Math.min(value, comp.effectiveMax));
                send(`体力を ${value} に変更しました`);
            } else if (typeof comp.setCurrentValue === "function") {
                comp.setCurrentValue(value);
                send(`${attribute} の値を ${value} に設定しました`);
            }
        }
    }
}
// ==========================================
// 5. /je:java_scoreboard 実装（クライテリア自動カウント再現）
// ==========================================
function handleScoreboardCommand(origin, category, action, target, arg1, arg2) {
    const send = (msg) => origin.sourceEntity?.sendMessage?.(msg);

    if (category === "objectives") {
        if (action === "add") {
            if (!target) return send("§cオブジェクト名を指定してください");
            if (world.scoreboard.getObjective(target)) return send(`§cオブジェクト '${target}' は既に存在します`);
            const criteria = arg1 || "dummy";
            const displayName = arg2 || target;
            world.scoreboard.addObjective(target, displayName);
            scoreCriteria.set(target, criteria);
            world.setDynamicProperty("je_criteria", JSON.stringify(Array.from(scoreCriteria.entries())));
            send(`スコアボード [${target}] (条件: ${criteria}) を作成しました`);
        } else if (action === "remove") {
            if (!world.scoreboard.getObjective(target)) return send(`§cオブジェクト '${target}' が見つかりません`);
            world.scoreboard.removeObjective(target);
            scoreCriteria.delete(target);
            world.setDynamicProperty("je_criteria", JSON.stringify(Array.from(scoreCriteria.entries())));
            send(`スコアボード [${target}] を削除しました`);
        }
        return;
    }

    if (category === "players") {
        const objective = arg1;
        const value = arg2;
        const obj = world.scoreboard.getObjective(objective);
        if (!obj) return send(`§cオブジェクト '${objective}' が見つかりません`);

        const players = target === "@a"
            ? world.getAllPlayers()
            : world.getAllPlayers().filter(p => p.name === target);
        const participants = players.length > 0 ? players : [target];

        for (const p of participants) {
            const current = obj.hasParticipant(p) ? obj.getScore(p) : 0;
            const num = Number(value) || 0;

            if (action === "set") {
                obj.setScore(p, num);
                send(`${target} の [${objective}] を ${num} に設定しました`);
            } else if (action === "add") {
                obj.setScore(p, current + num);
                send(`${target} の [${objective}] に ${num} を加算しました（現在: ${current + num}）`);
            } else if (action === "remove") {
                obj.setScore(p, current - num);
                send(`${target} の [${objective}] から ${num} を減算しました（現在: ${current - num}）`);
            } else if (action === "get") {
                send(`${target} の [${objective}] の値: ${current}`);
            } else if (action === "reset") {
                obj.removeParticipant(p);
                send(`${target} の [${objective}] をリセットしました`);
            }
        }
    }
}

// 起動時にクライテリア設定を復元
world.afterEvents.worldLoad.subscribe(() => {
    try {
        const cRaw = world.getDynamicProperty("je_criteria");
        if (cRaw) {
            for (const [k, v] of JSON.parse(cRaw)) scoreCriteria.set(k, v);
        }
    } catch {}
});

// 指定条件に一致する全オブジェクトへスコア加算するヘルパー
function addScoreByCriteria(player, matchFn, amount = 1) {
    if (!player || player.typeId !== "minecraft:player") return;
    for (const [objName, criteria] of scoreCriteria.entries()) {
        if (matchFn(criteria)) {
            const obj = world.scoreboard.getObjective(objName);
            if (obj) {
                const cur = obj.hasParticipant(player) ? obj.getScore(player) : 0;
                obj.setScore(player, cur + amount);
            }
        }
    }
}

// 死亡・キル数の自動カウント
world.afterEvents.entityDie.subscribe((ev) => {
    const dead = ev.deadEntity;
    const killer = ev.damageSource.damagingEntity;

    if (dead?.typeId === "minecraft:player") {
        addScoreByCriteria(dead, (c) => c === "deathCount");
    }
    if (killer?.typeId === "minecraft:player") {
        addScoreByCriteria(killer, (c) => c === "totalKillCount");
        if (dead?.typeId === "minecraft:player") {
            addScoreByCriteria(killer, (c) => c === "playerKillCount");
        }
    }
});

// ブロック採掘の自動カウント (minecraft.mined:ブロックID)
world.afterEvents.playerBreakBlock.subscribe((ev) => {
    const blockId = ev.brokenBlockPermutation.type.id.replace("minecraft:", "");
    addScoreByCriteria(ev.player, (c) => c === `minecraft.mined:${blockId}` || c === `minecraft.mined:minecraft:${blockId}`);
});

// アイテム使用の自動カウント (minecraft.used:アイテムID)
world.afterEvents.itemUse.subscribe((ev) => {
    const itemId = ev.itemStack.typeId.replace("minecraft:", "");
    addScoreByCriteria(ev.source, (c) => c === `minecraft.used:${itemId}` || c === `minecraft.used:minecraft:${itemId}`);
});

// 体力(health)・経験値レベル(level)のリアルタイム同期（毎5tick）
system.runInterval(() => {
    for (const [objName, criteria] of scoreCriteria.entries()) {
        if (criteria !== "health" && criteria !== "level") continue;
        const obj = world.scoreboard.getObjective(objName);
        if (!obj) continue;

        for (const player of world.getAllPlayers()) {
            if (criteria === "health") {
                const hp = Math.ceil(player.getComponent("minecraft:health")?.currentValue ?? 0);
                obj.setScore(player, hp);
            } else if (criteria === "level") {
                obj.setScore(player, player.level);
            }
        }
    }
}, 5);

// ==========================================
// 6. /je:bossbar 実装（紫デフォルト・現在値 & 最大値のスコア連動対応）
// ==========================================
function handleBossbarCommand(origin, action, id, subAction, value) {
    const send = (msg) => origin.sourceEntity?.sendMessage?.(msg);

    switch (action) {
        case "add":
            if (!id) return send("§cIDを指定してください");
            if (bossbars.has(id)) return send(`§cボスバー '${id}' は既に存在します`);
            bossbars.set(id, {
                name: subAction || id,
                color: "purple",
                value: 1000,
                max: 1000,
                visible: true,
                players: [],
                link: "",
                maxLink: ""
            });
            saveData();
            send(`カスタムボスバー [${subAction || id}] を作成しました`);
            break;

        case "remove":
            if (!bossbars.has(id)) return send(`§cボスバー '${id}' が見つかりません`);
            removeDummyEntities(id);
            bossbars.delete(id);
            saveData();
            send(`カスタムボスバー '${id}' を削除しました`);
            break;

        case "list":
            send(`カスタムボスバー一覧: ${Array.from(bossbars.keys()).join(", ") || "なし"}`);
            break;

        case "set": {
            const bar = bossbars.get(id);
            if (!bar) return send(`§cボスバー '${id}' が見つかりません`);

            if (subAction === "name") bar.name = value || "";
            else if (subAction === "color") {
                bar.color = value || "purple";
                removeDummyEntities(id);
            }
            else if (subAction === "value") bar.value = Number(value) || 0;
            else if (subAction === "max") bar.max = Math.max(1, Number(value) || 1000);
            else if (subAction === "visible") bar.visible = (value === "true");
            else if (subAction === "link") {
                bar.link = (!value || value === "none") ? "" : value;
            } else if (subAction === "max_link") {
                bar.maxLink = (!value || value === "none") ? "" : value;
            } else if (subAction === "players") {
                if (value === "@a") bar.players = world.getAllPlayers().map(p => p.name);
                else if (value === "none") bar.players = [];
                else if (value) bar.players = [value];
            }
            saveData();
            send(`ボスバー '${id}' の ${subAction} を更新しました`);
            break;
        }

        case "get": {
            const targetBar = bossbars.get(id);
            if (!targetBar) return send(`§cボスバー '${id}' が見つかりません`);
            send(`[${id}] ${subAction}: ${targetBar[subAction]}`);
            break;
        }
    }
}

function getLinkedScore(linkStr) {
    if (!linkStr || !linkStr.includes(":")) return null;
    const [objName, targetName] = linkStr.split(":");
    const obj = world.scoreboard.getObjective(objName);
    if (!obj) return null;
    const player = world.getAllPlayers().find(p => p.name === targetName);
    const participant = player || targetName;
    return obj.hasParticipant(participant) ? obj.getScore(participant) : null;
}
// ==========================================
// 7. 透明エンティティ追従 & 割合自動計算（HP1000基準・毎2tick）
// ==========================================
system.runInterval(() => {
    const colorPrefixMap = {
        purple: "",
        pink: "§d§r",
        blue: "§9§r",
        red: "§c§r",
        green: "§a§r",
        yellow: "§e§r",
        white: "§f§r"
    };

    for (const [id, data] of bossbars.entries()) {
        const linkedMax = getLinkedScore(data.maxLink);
        if (linkedMax !== null) data.max = Math.max(1, linkedMax);

        const linkedVal = getLinkedScore(data.link);
        if (linkedVal !== null) data.value = linkedVal;

        if (!data.visible || data.players.length === 0) {
            removeDummyEntities(id);
            continue;
        }

        const prefix = colorPrefixMap[data.color] || "";

        for (const playerName of data.players) {
            const player = world.getAllPlayers().find(p => p.name === playerName);
            if (!player) continue;

            const tag = `je_bb_${id}_${player.name}`;
            const dummies = player.dimension.getEntities({ type: "je:bossbar_dummy", tags: [tag] });
            const [firstDummy, ...extraDummies] = dummies;
            let dummy = firstDummy;

            for (const extra of extraDummies) {
                extra.remove();
            }

            if (!dummy) {
                dummy = player.dimension.spawnEntity("je:bossbar_dummy", {
                    x: player.location.x,
                    y: player.location.y - 10,
                    z: player.location.z
                });
                dummy.addTag(tag);
                dummy.addTag("je_bossbar_entity");
                dummy.addEffect("invisibility", 20000000, { amplifier: 0, showParticles: false });
            } else {
                dummy.teleport({
                    x: player.location.x,
                    y: player.location.y - 10,
                    z: player.location.z
                });
                if (!dummy.getEffect("invisibility")) {
                    dummy.addEffect("invisibility", 20000000, { amplifier: 0, showParticles: false });
                }
            }

            dummy.nameTag = `${prefix}${data.name}`;

            const healthComp = dummy.getComponent("minecraft:health");
            if (healthComp) {
                const safeMax = Math.max(1, data.max);
                const ratio = Math.max(0.001, Math.min(1, data.value / safeMax));
                const targetHp = Math.max(1, Math.round(ratio * 1000));
                if (healthComp.currentValue !== targetHp) {
                    healthComp.setCurrentValue(targetHp);
                }
            }
        }
    }
}, 2);

function removeDummyEntities(id) {
    for (const dimId of ["overworld", "nether", "the_end"]) {
        const dim = world.getDimension(dimId);
        const entities = dim.getEntities({ type: "je:bossbar_dummy" });
        for (const e of entities) {
            if (e.getTags().some(t => t.startsWith(`je_bb_${id}_`))) {
                e.remove();
            }
        }
    }
}


// ==========================================
// 8. @minecraft/server-ui ボスバー管理画面（最新server-ui対応）
// ==========================================
function openBossbarUI(player) {
    const form = new ActionFormData()
        .title("JE Bossbar 管理メニュー")
        .body("操作を選択してください（コマンドでも操作可能です）")
        .button("新規ボスバー作成")
        .button("既存ボスバーの編集・削除");

    form.show(player).then((res) => {
        if (res.canceled) return;
        if (res.selection === 0) openCreateBossbarForm(player);
        else openSelectBossbarForm(player);
    });
}

function openCreateBossbarForm(player) {
    const colors = ["purple", "pink", "blue", "red", "green", "yellow", "white"];
    const form = new ModalFormData()
        .title("新規ボスバー作成")
        .textField("ボスバーID（半角英数字）", "例: timer")
        .textField("表示名", "例: 制限時間")
        .dropdown("バーの色（要RP）", colors, { defaultValueIndex: 0 })
        .textField("最大値（手動設定時）", "1000", { defaultValue: "1000" })
        .textField("現在値の連動スコア（任意）", "例: hp:current")
        .textField("最大値の連動スコア（任意）", "例: hp:max")
        .toggle("作成後すぐに全員に表示する", { defaultValue: true });

    form.show(player).then((res) => {
        if (res.canceled) return;
        const [id, name, colorIdx, maxStr, linkStr, maxLinkStr, showAll] = res.formValues;
        if (!id || bossbars.has(id)) {
            player.sendMessage("§c無効なID、または既に存在するIDです");
            return;
        }
        const maxVal = Math.max(1, Number(maxStr) || 1000);
        bossbars.set(id, {
            name: name || id,
            color: colors[colorIdx],
            value: maxVal,
            max: maxVal,
            visible: true,
            players: showAll ? world.getAllPlayers().map(p => p.name) : [],
            link: linkStr ? linkStr.trim() : "",
            maxLink: maxLinkStr ? maxLinkStr.trim() : ""
        });
        saveData();
        player.sendMessage(`§aボスバー [${id}] を作成しました`);
    });
}

function openSelectBossbarForm(player) {
    const ids = Array.from(bossbars.keys());
    if (ids.length === 0) {
        player.sendMessage("§e作成済みのボスバーがありません");
        return;
    }
    const form = new ActionFormData()
        .title("編集するボスバーを選択")
        .body("編集または削除したいボスバーを選んでください");

    for (const id of ids) {
        const b = bossbars.get(id);
        form.button(`${b.name} (${id})\n[${b.value}/${b.max}] 色:${b.color}`);
    }

    form.show(player).then((res) => {
        if (res.canceled) return;
        openEditBossbarForm(player, ids[res.selection]);
    });
}

function openEditBossbarForm(player, id) {
    const bar = bossbars.get(id);
    if (!bar) return;
    const colors = ["purple", "pink", "blue", "red", "green", "yellow", "white"];
    const currentColorIdx = Math.max(0, colors.indexOf(bar.color));

    const form = new ModalFormData()
        .title(`ボスバー編集: ${id}`)
        .textField("表示名", "表示名を入力", { defaultValue: bar.name })
        .dropdown("バーの色（要RP）", colors, { defaultValueIndex: currentColorIdx })
        .textField("現在値（連動中は自動上書き）", "数値", { defaultValue: String(bar.value) })
        .textField("最大値（連動中は自動上書き）", "数値", { defaultValue: String(bar.max) })
        .textField("現在値の連動スコア（空欄で解除）", "例: hp:current", { defaultValue: bar.link || "" })
        .textField("最大値の連動スコア（空欄で解除）", "例: hp:max", { defaultValue: bar.maxLink || "" })
        .toggle("表示状態（ON/OFF）", { defaultValue: bar.visible })
        .toggle("このボスバーを削除する", { defaultValue: false });

    form.show(player).then((res) => {
        if (res.canceled) return;
        const [newName, colorIdx, valStr, maxStr, linkStr, maxLinkStr, isVisible, isDelete] = res.formValues;

        if (isDelete) {
            removeDummyEntities(id);
            bossbars.delete(id);
            saveData();
            player.sendMessage(`§cボスバー [${id}] を削除しました`);
            return;
        }

        const colorChanged = (bar.color !== colors[colorIdx]);
        bar.name = newName || id;
        bar.color = colors[colorIdx];
        bar.max = Math.max(1, Number(maxStr) || 1000);
        bar.value = Math.max(0, Math.min(bar.max, Number(valStr) || 0));
        bar.link = linkStr ? linkStr.trim() : "";
        bar.maxLink = maxLinkStr ? maxLinkStr.trim() : "";
        bar.visible = isVisible;
        if (colorChanged) removeDummyEntities(id);
        saveData();
    });
}

// ==========================================
// 9. /je:data 実装（Health, Speed, NoAI, Pos, CustomName, Tags, storage）
// ==========================================
function handleDataCommand(origin, action, targetType, target, path, subAction, mode, value) {
    const send = (msg) => origin.sourceEntity?.sendMessage?.(msg);

    // --- ストレージ操作 (storage) ---
    if (targetType === "storage") {
        let store = dataStorage.get(target) || {};

        if (action === "get") {
            const res = path ? store[path] : store;
            send(`[storage: ${target}] ${path || "root"}: ${JSON.stringify(res ?? null)}`);
            return;
        }
        if (action === "modify" && path && subAction === "set") {
            let parsed = value;
            try { parsed = JSON.parse(value); } catch {}
            store[path] = parsed;
            dataStorage.set(target, store);
            saveData();
            send(`[storage: ${target}] の ${path} を ${JSON.stringify(parsed)} に設定しました`);
            return;
        }
        if (action === "remove") {
            if (path) {
                delete store[path];
                dataStorage.set(target, store);
            } else {
                dataStorage.delete(target);
            }
            saveData();
            send(`[storage: ${target}] のデータを削除しました`);
            return;
        }
    }

    // --- エンティティ操作 (entity) ---
    if (targetType === "entity") {
        const entities = resolveEntities(origin, target);
        if (entities.length === 0) return send("§c対象エンティティが見つかりません");

        for (const entity of entities) {
            // 取得 (get)
            if (action === "get") {
                if (!path) {
                    const hp = entity.getComponent("minecraft:health")?.currentValue ?? 0;
                    const spd = entity.getComponent("minecraft:movement")?.currentValue ?? 0;
                    const pos = [entity.location.x.toFixed(2), entity.location.y.toFixed(2), entity.location.z.toFixed(2)];
                    send(`${entity.typeId}: {Health:${hp}, Speed:${spd}, NoAI:${entity.hasTag("je_noai") ? 1 : 0}, Pos:[${pos.join(",")}]}`);
                } else if (path === "Health") {
                    send(`Health: ${entity.getComponent("minecraft:health")?.currentValue ?? 0}`);
                } else if (path === "Speed" || path === "movement_speed") {
                    send(`Speed: ${entity.getComponent("minecraft:movement")?.currentValue ?? 0}`);
                } else if (path === "NoAI") {
                    send(`NoAI: ${entity.hasTag("je_noai") ? 1 : 0}`);
                } else if (path === "Pos") {
                    const l = entity.location;
                    send(`Pos: [${l.x.toFixed(2)}, ${l.y.toFixed(2)}, ${l.z.toFixed(2)}]`);
                } else if (path === "CustomName") {
                    send(`CustomName: "${entity.nameTag || ""}"`);
                } else if (path === "Tags") {
                    send(`Tags: ${JSON.stringify(entity.getTags())}`);
                }
                continue;
            }

            // 変更 (modify)
            if (action === "modify" && path) {
                if (path === "Health" && subAction === "set") {
                    const hpComp = entity.getComponent("minecraft:health");
                    if (hpComp) {
                        const newHp = Math.max(0, Math.min(hpComp.effectiveMax, Number(value) || 0));
                        hpComp.setCurrentValue(newHp);
                        send(`${entity.typeId} の Health を ${newHp} に設定しました`);
                    }
                } else if ((path === "Speed" || path === "movement_speed") && subAction === "set") {
                    const mvComp = entity.getComponent("minecraft:movement");
                    if (mvComp) {
                        const newSpd = Number(value) || 0;
                        mvComp.setCurrentValue(newSpd);
                        send(`${entity.typeId} の Speed を ${newSpd} に設定しました`);
                    }
                } else if (path === "NoAI" && subAction === "set") {
                    const enable = (value === "1" || value === "true" || value === "1b");
                    if (enable) {
                        entity.addTag("je_noai");
                        noAiEntities.set(entity.id, {
                            location: { ...entity.location },
                            rotation: { ...entity.getRotation() },
                            dimId: entity.dimension.id
                        });
                        send(`${entity.typeId} の NoAI を有効化しました`);
                    } else {
                        entity.removeTag("je_noai");
                        noAiEntities.delete(entity.id);
                        send(`${entity.typeId} の NoAI を解除しました`);
                    }
                } else if (path === "Pos" && subAction === "set" && value) {
                    const coords = value.replace(/[\[\]]/g, "").split(",").map(Number);
                    if (coords.length === 3 && coords.every(n => !isNaN(n))) {
                        entity.teleport({ x: coords[0], y: coords[1], z: coords[2] });
                        if (noAiEntities.has(entity.id)) {
                            noAiEntities.get(entity.id).location = { x: coords[0], y: coords[1], z: coords[2] };
                        }
                        send(`${entity.typeId} の Pos を [${coords.join(", ")}] に設定しました`);
                    }
                } else if (path === "CustomName" && subAction === "set") {
                    entity.nameTag = (value || "").replace(/^"|"$/g, "");
                    send(`CustomName を "${entity.nameTag}" に設定しました`);
                } else if (path === "Tags") {
                    if (subAction === "append" && value) entity.addTag(value);
                    else if (subAction === "remove" && value) entity.removeTag(value);
                    send(`Tags を更新しました`);
                }
            }

            // 削除 (remove)
            if (action === "remove") {
                if (path === "CustomName") entity.nameTag = "";
                else if (path === "NoAI") {
                    entity.removeTag("je_noai");
                    noAiEntities.delete(entity.id);
                }
                send(`${entity.typeId} の ${path} をリセットしました`);
            }
        }
    }
}

// 簡易ターゲット解決ヘルパー
function resolveEntities(origin, targetStr) {
    if (targetStr === "@s" && origin.sourceEntity) return [origin.sourceEntity];
    if (targetStr === "@a") return world.getAllPlayers();
    if (targetStr === "@e") {
        const res = [];
        for (const d of ["overworld", "nether", "the_end"]) {
            res.push(...world.getDimension(d).getEntities());
        }
        return res;
    }
    const player = world.getAllPlayers().find(p => p.name === targetStr);
    if (player) return [player];

    // @e[type=zombie] や @e[tag=boss] などの簡易パース
    if (targetStr.startsWith("@e[") && targetStr.endsWith("]")) {
        const inner = targetStr.slice(3, -1);
        const query = {};
        for (const part of inner.split(",")) {
            const [k, v] = part.split("=").map(s => s.trim());
            if (k === "type") query.type = v;
            if (k === "tag") query.tags = [v];
            if (k === "name") query.name = v;
        }
        const dim = origin.sourceEntity?.dimension || world.getDimension("overworld");
        return dim.getEntities(query);
    }
    return [];
}

// ==========================================
// 10. NoAI エンティティの座標・視線固定ループ（毎tick）
// ==========================================
system.runInterval(() => {
    for (const dimId of ["overworld", "nether", "the_end"]) {
        const dim = world.getDimension(dimId);
        const locked = dim.getEntities({ tags: ["je_noai"] });
        for (const e of locked) {
            if (!noAiEntities.has(e.id)) {
                noAiEntities.set(e.id, {
                    location: { ...e.location },
                    rotation: { ...e.getRotation() },
                    dimId: dim.id
                });
            }
            const state = noAiEntities.get(e.id);
            e.teleport(state.location, { rotation: state.rotation });
        }
    }
}, 1);
