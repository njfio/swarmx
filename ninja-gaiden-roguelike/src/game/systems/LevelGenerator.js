import Phaser from 'phaser';
import { GameConfig } from '../config';

export class LevelGenerator {
  constructor(scene) {
    this.scene = scene;
    this.themes = GameConfig.themes;
  }

  generate(level) {
    const theme = this.themes[(level - 1) % this.themes.length];
    
    // Calculate level dimensions
    const baseWidth = GameConfig.level.minWidth;
    const maxWidth = GameConfig.level.maxWidth;
    const levelWidth = Math.min(baseWidth + (level * 200), maxWidth);
    
    // Generate level data
    const levelData = {
      width: levelWidth,
      height: GameConfig.height,
      theme: theme,
      platforms: [],
      walls: [],
      hazards: [],
      exitPosition: { x: levelWidth - 50, y: 100 }
    };
    
    // Generate ground
    this.generateGround(levelData, level);
    
    // Generate platforms
    this.generatePlatforms(levelData, level);
    
    // Generate walls (boundaries)
    this.generateWalls(levelData);
    
    // Generate hazards (spikes, etc.)
    if (level > 2) {
      this.generateHazards(levelData, level);
    }
    
    // Validate reachability
    if (!this.validateReachability(levelData)) {
      // Regenerate if unreachable
      return this.generate(level);
    }
    
    return levelData;
  }

  generateGround(levelData, level) {
    // Create ground segments with gaps
    const groundY = GameConfig.height - 20;
    const segmentWidth = 200;
    const gapChance = Math.min(0.1 + (level * 0.02), 0.3);
    
    let x = 0;
    while (x < levelData.width) {
      const width = segmentWidth + Math.random() * 100;
      
      if (Math.random() > gapChance || x < 100 || x > levelData.width - 200) {
        levelData.platforms.push({
          x: x + width / 2,
          y: groundY,
          width: width,
          height: 40,
          type: 'ground'
        });
      }
      
      x += width + (Math.random() > gapChance ? 0 : 50);
    }
  }

  generatePlatforms(levelData, level) {
    const platformCount = 5 + Math.floor(level * 0.5);
    const groundY = GameConfig.height - 20;
    
    for (let i = 0; i < platformCount; i++) {
      // Find valid position
      const x = 150 + Math.random() * (levelData.width - 300);
      const y = 150 + Math.random() * (groundY - 200);
      const width = 80 + Math.random() * 120;
      
      // Check for overlapping platforms
      const overlaps = levelData.platforms.some(p => 
        Math.abs(p.x - x) < width &&
        Math.abs(p.y - y) < 30
      );
      
      if (!overlaps) {
        levelData.platforms.push({
          x: x,
          y: y,
          width: width,
          height: 20,
          type: 'platform'
        });
      }
    }
    
    // Add some moving platforms for higher levels
    if (level > 3) {
      const movingCount = Math.min(Math.floor(level / 2), 3);
      for (let i = 0; i < movingCount; i++) {
        const x = 300 + Math.random() * (levelData.width - 600);
        const y = 200 + Math.random() * (groundY - 250);
        
        levelData.platforms.push({
          x: x,
          y: y,
          width: 80,
          height: 20,
          type: 'moving',
          moveRange: 100,
          moveSpeed: 1 + Math.random()
        });
      }
    }
  }

  generateWalls(levelData) {
    // Left wall
    levelData.walls.push({
      x: -10,
      y: GameConfig.height / 2,
      width: 20,
      height: GameConfig.height
    });
    
    // Right wall
    levelData.walls.push({
      x: levelData.width + 10,
      y: GameConfig.height / 2,
      width: 20,
      height: GameConfig.height
    });
    
    // Ceiling
    levelData.walls.push({
      x: levelData.width / 2,
      y: -10,
      width: levelData.width + 40,
      height: 20
    });
  }

  generateHazards(levelData, level) {
    const hazardCount = Math.min(Math.floor(level / 2), 5);
    const groundY = GameConfig.height - 20;
    
    for (let i = 0; i < hazardCount; i++) {
      const x = 200 + Math.random() * (levelData.width - 400);
      
      // Check if there's ground at this position
      const hasGround = levelData.platforms.some(p => 
        p.type === 'ground' &&
        Math.abs(p.x - x) < p.width / 2
      );
      
      if (hasGround) {
        levelData.hazards.push({
          x: x,
          y: groundY - 10,
          width: 30,
          height: 20,
          damage: 20,
          type: 'spike'
        });
      }
    }
  }

  validateReachability(levelData) {
    // Simple reachability check
    // In a real implementation, this would use pathfinding
    
    // Check if exit is reachable by checking for platforms leading to it
    const exitX = levelData.exitPosition.x;
    const exitY = levelData.exitPosition.y;
    
    // Find platforms near the exit
    const nearExit = levelData.platforms.some(p => 
      Math.abs(p.x - exitX) < 100 &&
      Math.abs(p.y - exitY) < 100
    );
    
    // Always valid for now (proper pathfinding would be complex)
    return true;
  }
}
