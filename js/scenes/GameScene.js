import { TILE_SIZE, MAP_WIDTH, MAP_HEIGHT, PLAYER, ENEMY_TYPES, AI_CONFIG } from '../utils/Constants.js';
import DungeonGenerator from '../systems/DungeonGenerator.js';
import QLearningAI from '../systems/QLearningAI.js';

export default class GameScene extends Phaser.Scene {
    constructor() {
        super('GameScene');
        this.dungeonGenerator = new DungeonGenerator();
        this.ai = new QLearningAI();
        this.enemies = [];
        this.items = [];
        this.currentLevel = 1;
        this.score = 0;
        this.isAIEnabled = true;
        this.aiActionTimer = 0;
        this.aiActionDelay = 150; // ms between AI actions
        this.lastState = null;
        this.lastAction = null;
        this.episodeSteps = 0;
        this.maxEpisodeSteps = 500;
    }

    create() {
        // Initialize game state
        this.player = null;
        this.enemies = [];
        this.items = [];
        this.stairs = null;
        this.tileSprites = [];
        
        // Camera setup
        this.cameras.main.setBackgroundColor('#1a1a1a');
        
        // Generate dungeon
        this.generateLevel();
        
        // Setup input
        this.cursors = this.input.keyboard.createCursorKeys();
        this.wasd = {
            up: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W),
            down: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S),
            left: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A),
            right: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D)
        };
        
        // AI toggle button
        document.getElementById('toggle-ai').addEventListener('click', () => {
            this.isAIEnabled = !this.isAIEnabled;
            document.getElementById('ai-mode').textContent = this.isAIEnabled ? 'Training' : 'Manual';
            document.getElementById('toggle-ai').textContent = this.isAIEnabled ? 'Disable AI' : 'Enable AI';
        });
        
        // Reset AI button
        document.getElementById('reset-ai').addEventListener('click', () => {
            this.ai.reset();
            this.updateAIUI();
        });
        
        // Start UI scene
        this.scene.launch('UIScene');
        
        // Initial UI update
        this.updateUI();
    }

    generateLevel() {
        // Clear existing entities
        this.clearLevel();
        
        // Generate dungeon
        const dungeon = this.dungeonGenerator.generate(this.currentLevel);
        this.dungeonData = dungeon;
        
        // Render tiles
        this.renderTiles(dungeon.tiles);
        
        // Spawn player
        this.spawnPlayer(dungeon.playerSpawn.x, dungeon.playerSpawn.y);
        
        // Spawn enemies
        const enemyCount = Math.min(5 + this.currentLevel * 2, 20);
        const enemyPositions = this.dungeonGenerator.getEnemyPositions(enemyCount);
        this.spawnEnemies(enemyPositions);
        
        // Spawn items
        const itemCount = Math.floor(Math.random() * 5) + 3;
        const itemPositions = this.dungeonGenerator.getItemPositions(itemCount);
        this.spawnItems(itemPositions);
        
        // Spawn stairs
        if (dungeon.stairsPosition) {
            this.spawnStairs(dungeon.stairsPosition.x, dungeon.stairsPosition.y);
        }
        
        // Camera follow player
        this.cameras.main.startFollow(this.player.sprite, true, 0.1, 0.1);
        this.cameras.main.setZoom(1);
        
        this.episodeSteps = 0;
    }

    clearLevel() {
        // Clear tiles
        this.tileSprites.forEach(sprite => sprite.destroy());
        this.tileSprites = [];
        
        // Clear enemies
        this.enemies.forEach(enemy => {
            if (enemy.sprite) enemy.sprite.destroy();
            if (enemy.healthBar) enemy.healthBar.destroy();
        });
        this.enemies = [];
        
        // Clear items
        this.items.forEach(item => {
            if (item.sprite) item.sprite.destroy();
        });
        this.items = [];
        
        // Clear player
        if (this.player) {
            if (this.player.sprite) this.player.sprite.destroy();
            if (this.player.healthBar) this.player.healthBar.destroy();
        }
        this.player = null;
        
        // Clear stairs
        if (this.stairs) {
            if (this.stairs.sprite) this.stairs.sprite.destroy();
        }
        this.stairs = null;
    }

    renderTiles(tiles) {
        for (let y = 0; y < MAP_HEIGHT; y++) {
            for (let x = 0; x < MAP_WIDTH; x++) {
                const tileType = tiles[y][x];
                const texture = tileType === 0 ? 'floor' : 'wall';
                const sprite = this.add.image(x * TILE_SIZE, y * TILE_SIZE, texture).setOrigin(0);
                this.tileSprites.push(sprite);
            }
        }
    }

    spawnPlayer(x, y) {
        const sprite = this.add.image(x * TILE_SIZE, y * TILE_SIZE, 'player').setOrigin(0);
        sprite.setDepth(10);
        
        // Health bar
        const healthBar = this.add.graphics();
        healthBar.setDepth(11);
        
        this.player = {
            sprite: sprite,
            healthBar: healthBar,
            x: x,
            y: y,
            health: PLAYER.health,
            maxHealth: PLAYER.health,
            damage: PLAYER.damage
        };
        
        this.updatePlayerHealthBar();
    }

    spawnEnemies(positions) {
        const enemyTypes = ['RAT', 'SKELETON', 'DEMON'];
        
        positions.forEach((pos, index) => {
            const typeKey = enemyTypes[index % enemyTypes.length];
            const type = ENEMY_TYPES[typeKey];
            
            // Scale stats with level
            const levelMultiplier = 1 + (this.currentLevel - 1) * 0.2;
            const health = Math.floor(type.health * levelMultiplier);
            
            const textureKey = typeKey.toLowerCase();
            const sprite = this.add.image(pos.x * TILE_SIZE, pos.y * TILE_SIZE, textureKey).setOrigin(0);
            sprite.setDepth(5);
            
            // Health bar
            const healthBar = this.add.graphics();
            healthBar.setDepth(6);
            
            const enemy = {
                sprite: sprite,
                healthBar: healthBar,
                type: typeKey,
                x: pos.x,
                y: pos.y,
                health: health,
                maxHealth: health,
                damage: Math.floor(type.damage * levelMultiplier),
                xp: type.xp
            };
            
            this.enemies.push(enemy);
            this.updateEnemyHealthBar(enemy);
        });
    }

    spawnItems(positions) {
        positions.forEach(pos => {
            const sprite = this.add.image(pos.x * TILE_SIZE, pos.y * TILE_SIZE, 'health_potion').setOrigin(0);
            sprite.setDepth(3);
            
            this.items.push({
                sprite: sprite,
                type: 'health_potion',
                x: pos.x,
                y: pos.y,
                healAmount: 25
            });
        });
    }

    spawnStairs(x, y) {
        const sprite = this.add.image(x * TILE_SIZE, y * TILE_SIZE, 'stairs').setOrigin(0);
        sprite.setDepth(2);
        
        this.stairs = {
            sprite: sprite,
            x: x,
            y: y
        };
    }

    update(time, delta) {
        if (!this.player) return;
        
        // Increment episode steps
        this.episodeSteps++;
        
        // Check for episode end (timeout)
        if (this.episodeSteps >= this.maxEpisodeSteps) {
            this.endEpisode(-10, 'timeout');
            return;
        }
        
        let action = null;
        
        if (this.isAIEnabled) {
            // AI action
            this.aiActionTimer += delta;
            if (this.aiActionTimer >= this.aiActionDelay) {
                this.aiActionTimer = 0;
                action = this.performAIAction();
            }
        } else {
            // Manual controls
            action = this.handleInput();
        }
        
        // Update enemy AI (simple chase/wander)
        this.updateEnemies();
        
        // Update UI
        this.updateUI();
    }

    handleInput() {
        let dx = 0;
        let dy = 0;
        
        if (Phaser.Input.Keyboard.JustDown(this.cursors.left) || Phaser.Input.Keyboard.JustDown(this.wasd.left)) {
            dx = -1;
        } else if (Phaser.Input.Keyboard.JustDown(this.cursors.right) || Phaser.Input.Keyboard.JustDown(this.wasd.right)) {
            dx = 1;
        } else if (Phaser.Input.Keyboard.JustDown(this.cursors.up) || Phaser.Input.Keyboard.JustDown(this.wasd.up)) {
            dy = -1;
        } else if (Phaser.Input.Keyboard.JustDown(this.cursors.down) || Phaser.Input.Keyboard.JustDown(this.wasd.down)) {
            dy = 1;
        }
        
        if (dx !== 0 || dy !== 0) {
            return this.movePlayer(dx, dy);
        }
        
        return null;
    }

    performAIAction() {
        const state = this.getAIState();
        const action = this.ai.getAction(state);
        
        let dx = 0;
        let dy = 0;
        
        // Map action to movement
        switch (action) {
            case 0: dy = -1; break; // Up
            case 1: dy = 1; break;  // Down
            case 2: dx = -1; break; // Left
            case 3: dx = 1; break;  // Right
            case 4: break;          // Wait
        }
        
        this.lastState = state;
        this.lastAction = action;
        
        const result = this.movePlayer(dx, dy);
        
        // Learn from action
        const newState = this.getAIState();
        const reward = this.calculateReward(result);
        const done = this.player.health <= 0 || this.episodeSteps >= this.maxEpisodeSteps;
        
        if (this.lastState) {
            this.ai.learn(this.lastState, this.lastAction, reward, newState, done);
        }
        
        if (done) {
            this.endEpisode(reward, this.player.health <= 0 ? 'death' : 'timeout');
        }
        
        this.updateAIUI();
        
        return action;
    }

    getAIState() {
        // Find nearest enemy
        let nearestEnemyDist = Infinity;
        let nearestEnemyAngle = 0;
        let enemiesNearby = 0;
        
        this.enemies.forEach(enemy => {
            const dx = enemy.x - this.player.x;
            const dy = enemy.y - this.player.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            
            if (dist < nearestEnemyDist) {
                nearestEnemyDist = dist;
                nearestEnemyAngle = Math.atan2(dy, dx);
            }
            
            if (dist < 5) enemiesNearby++;
        });
        
        // Find nearest item
        let nearestItemDist = Infinity;
        let nearestItemAngle = 0;
        
        this.items.forEach(item => {
            const dx = item.x - this.player.x;
            const dy = item.y - this.player.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            
            if (dist < nearestItemDist) {
                nearestItemDist = dist;
                nearestItemAngle = Math.atan2(dy, dx);
            }
        });
        
        // Find stairs distance
        let stairsDist = Infinity;
        if (this.stairs) {
            const dx = this.stairs.x - this.player.x;
            const dy = this.stairs.y - this.player.y;
            stairsDist = Math.sqrt(dx * dx + dy * dy);
        }
        
        // Check if in combat (enemy adjacent)
        const inCombat = this.enemies.some(e => 
            Math.abs(e.x - this.player.x) <= 1 && Math.abs(e.y - this.player.y) <= 1
        );
        
        return {
            playerHealth: this.player.health,
            nearestEnemyDist: nearestEnemyDist,
            nearestEnemyAngle: nearestEnemyAngle,
            nearestItemDist: nearestItemDist,
            nearestItemAngle: nearestItemAngle,
            stairsDist: stairsDist,
            enemiesNearby: enemiesNearby,
            inCombat: inCombat
        };
    }

    calculateReward(result) {
        let reward = -0.1; // Small negative for each step (encourage efficiency)
        
        if (result) {
            if (result.enemyKilled) {
                reward += 10;
            }
            if (result.itemCollected) {
                reward += 5;
            }
            if (result.reachedStairs) {
                reward += 50;
            }
            if (result.damageTaken) {
                reward -= result.damageTaken * 0.5;
            }
            if (result.playerDied) {
                reward -= 100;
            }
        }
        
        return reward;
    }

    endEpisode(reward, reason) {
        if (this.lastState) {
            const finalState = this.getAIState();
            this.ai.learn(this.lastState, this.lastAction, reward, finalState, true);
        }
        
        this.ai.endEpisode();
        
        // Reset for new episode
        if (reason === 'death' || reason === 'timeout') {
            this.currentLevel = 1;
            this.score = 0;
            this.generateLevel();
        }
        
        this.updateAIUI();
    }

    movePlayer(dx, dy) {
        const newX = this.player.x + dx;
        const newY = this.player.y + dy;
        
        // Check bounds
        if (newX < 0 || newX >= MAP_WIDTH || newY < 0 || newY >= MAP_HEIGHT) {
            return null;
        }
        
        // Check wall collision
        if (this.dungeonData.tiles[newY][newX] === 1) {
            return null;
        }
        
        // Check enemy collision (combat)
        const enemy = this.enemies.find(e => e.x === newX && e.y === newY);
        if (enemy) {
            return this.attackEnemy(enemy);
        }
        
        // Move player
        this.player.x = newX;
        this.player.y = newY;
        this.player.sprite.setPosition(newX * TILE_SIZE, newY * TILE_SIZE);
        
        // Check item collection
        const itemIndex = this.items.findIndex(i => i.x === newX && i.y === newY);
        if (itemIndex !== -1) {
            return this.collectItem(itemIndex);
        }
        
        // Check stairs
        if (this.stairs && this.stairs.x === newX && this.stairs.y === newY) {
            return this.descendStairs();
        }
        
        this.updatePlayerHealthBar();
        
        return { moved: true };
    }

    attackEnemy(enemy) {
        // Player attacks
        enemy.health -= this.player.damage;
        this.updateEnemyHealthBar(enemy);
        
        let result = { enemyKilled: false };
        
        if (enemy.health <= 0) {
            // Enemy dies
            enemy.sprite.destroy();
            enemy.healthBar.destroy();
            this.enemies = this.enemies.filter(e => e !== enemy);
            this.score += enemy.xp;
            result.enemyKilled = true;
        } else {
            // Enemy counterattacks
            this.player.health -= enemy.damage;
            result.damageTaken = enemy.damage;
            
            if (this.player.health <= 0) {
                this.player.health = 0;
                result.playerDied = true;
            }
            
            this.updatePlayerHealthBar();
        }
        
        this.updateUI();
        
        return result;
    }

    collectItem(index) {
        const item = this.items[index];
        
        if (item.type === 'health_potion') {
            const oldHealth = this.player.health;
            this.player.health = Math.min(this.player.maxHealth, this.player.health + item.healAmount);
            this.score += 5;
            this.updatePlayerHealthBar();
        }
        
        item.sprite.destroy();
        this.items.splice(index, 1);
        
        this.updateUI();
        
        return { itemCollected: true };
    }

    descendStairs() {
        this.currentLevel++;
        this.score += 100;
        this.generateLevel();
        
        return { reachedStairs: true };
    }

    updateEnemies() {
        this.enemies.forEach(enemy => {
            // Simple AI: move toward player if close, otherwise wander
            const dx = this.player.x - enemy.x;
            const dy = this.player.y - enemy.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            
            let moveX = 0;
            let moveY = 0;
            
            if (dist < 8 && Math.random() < 0.5) {
                // Chase player
                if (Math.abs(dx) > Math.abs(dy)) {
                    moveX = dx > 0 ? 1 : -1;
                } else {
                    moveY = dy > 0 ? 1 : -1;
                }
            } else if (Math.random() < 0.3) {
                // Random wander
                const dir = Math.floor(Math.random() * 4);
                switch (dir) {
                    case 0: moveY = -1; break;
                    case 1: moveY = 1; break;
                    case 2: moveX = -1; break;
                    case 3: moveX = 1; break;
                }
            }
            
            // Check if enemy can move
            const newX = enemy.x + moveX;
            const newY = enemy.y + moveY;
            
            if (newX >= 0 && newX < MAP_WIDTH && newY >= 0 && newY < MAP_HEIGHT) {
                if (this.dungeonData.tiles[newY][newX] === 0) {
                    // Check if moving into player
                    if (newX === this.player.x && newY === this.player.y) {
                        // Attack player
                        this.player.health -= enemy.damage;
                        this.updatePlayerHealthBar();
                        
                        if (this.player.health <= 0) {
                            this.player.health = 0;
                            if (this.isAIEnabled) {
                                this.endEpisode(-100, 'death');
                            }
                        }
                        
                        this.updateUI();
                    } else if (!this.enemies.some(e => e !== enemy && e.x === newX && e.y === newY)) {
                        // Move enemy
                        enemy.x = newX;
                        enemy.y = newY;
                        enemy.sprite.setPosition(newX * TILE_SIZE, newY * TILE_SIZE);
                        this.updateEnemyHealthBar(enemy);
                    }
                }
            }
        });
    }

    updatePlayerHealthBar() {
        if (!this.player || !this.player.healthBar) return;
        
        const bar = this.player.healthBar;
        bar.clear();
        
        const width = TILE_SIZE;
        const height = 4;
        const x = this.player.x * TILE_SIZE;
        const y = this.player.y * TILE_SIZE - 6;
        
        // Background
        bar.fillStyle(0x333333);
        bar.fillRect(x, y, width, height);
        
        // Health
        const healthPercent = this.player.health / this.player.maxHealth;
        const healthColor = healthPercent > 0.5 ? 0x00ff00 : (healthPercent > 0.25 ? 0xffff00 : 0xff0000);
        bar.fillStyle(healthColor);
        bar.fillRect(x, y, width * healthPercent, height);
    }

    updateEnemyHealthBar(enemy) {
        if (!enemy || !enemy.healthBar) return;
        
        const bar = enemy.healthBar;
        bar.clear();
        
        const width = TILE_SIZE;
        const height = 3;
        const x = enemy.x * TILE_SIZE;
        const y = enemy.y * TILE_SIZE - 5;
        
        // Background
        bar.fillStyle(0x333333);
        bar.fillRect(x, y, width, height);
        
        // Health
        const healthPercent = enemy.health / enemy.maxHealth;
        bar.fillStyle(0xff4444);
        bar.fillRect(x, y, width * healthPercent, height);
    }

    updateUI() {
        if (!this.player) return;
        
        document.getElementById('health-text').textContent = Math.ceil(this.player.health);
        document.getElementById('health-bar').style.width = (this.player.health / this.player.maxHealth * 100) + '%';
        document.getElementById('level-text').textContent = this.currentLevel;
        document.getElementById('score-text').textContent = this.score;
        document.getElementById('enemies-text').textContent = this.enemies.length;
    }

    updateAIUI() {
        document.getElementById('ai-mode').textContent = this.isAIEnabled ? 'Training' : 'Manual';
        document.getElementById('ai-episodes').textContent = this.ai.episodes;
        document.getElementById('ai-epsilon').textContent = this.ai.epsilon.toFixed(3);
        document.getElementById('ai-reward').textContent = this.ai.getAverageReward().toFixed(2);
    }
}
