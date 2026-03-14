/**
 * Ninja Dungeon RL - Inventory Display Component
 * 
 * Shows player inventory with item icons, quantities, and tooltips.
 */

import Phaser from 'phaser';
import { InventorySlot, ItemType } from '@types/index';

// Inventory configuration
interface InventoryConfig {
  x: number;
  y: number;
  slotSize: number;
  slotPadding: number;
  maxSlots: number;
  showTooltips: boolean;
  showKeybinds: boolean;
  backgroundColor: number;
  borderColor: number;
  selectedColor: number;
}

const DEFAULT_CONFIG: InventoryConfig = {
  x: 10,
  y: 160,
  slotSize: 32,
  slotPadding: 4,
  maxSlots: 5,
  showTooltips: true,
  showKeybinds: true,
  backgroundColor: 0x16213e,
  borderColor: 0x0f3460,
  selectedColor: 0xe94560
};

// Item display data
interface ItemDisplay {
  type: ItemType;
  icon: string;
  name: string;
  description: string;
  color: number;
}

const ITEM_DISPLAYS: Record<string, ItemDisplay> = {
  [ItemType.HEALTH_POTION]: {
    type: ItemType.HEALTH_POTION,
    icon: '❤️',
    name: 'Health Potion',
    description: 'Restores 25 HP',
    color: 0xff0000
  },
  [ItemType.POWER_UP]: {
    type: ItemType.POWER_UP,
    icon: '⚡',
    name: 'Power Up',
    description: '+10 Attack for 30s',
    color: 0xffd700
  },
  [ItemType.KEY]: {
    type: ItemType.KEY,
    icon: '🔑',
    name: 'Key',
    description: 'Opens locked doors',
    color: 0xffd700
  },
  [ItemType.SPEED_BOOST]: {
    type: ItemType.SPEED_BOOST,
    icon: '💨',
    name: 'Speed Boost',
    description: '+30% Speed for 20s',
    color: 0x00bfff
  },
  [ItemType.EXTRA_LIFE]: {
    type: ItemType.EXTRA_LIFE,
    icon: '💖',
    name: 'Extra Life',
    description: '+50 Max HP',
    color: 0xff1493
  }
};

export class InventoryDisplay {
  private scene: Phaser.Scene;
  private config: InventoryConfig;
  
  private container!: Phaser.GameObjects.Container;
  private titleText!: Phaser.GameObjects.Text;
  private slots: Phaser.GameObjects.Container[] = [];
  private slotGraphics: Phaser.GameObjects.Graphics[] = [];
  private itemIcons: Phaser.GameObjects.Text[] = [];
  private quantityTexts: Phaser.GameObjects.Text[] = [];
  private keybindTexts: Phaser.GameObjects.Text[] = [];
  private tooltipContainer!: Phaser.GameObjects.Container;
  private tooltipText!: Phaser.GameObjects.Text;
  
  private inventory: InventorySlot[] = [];
  private selectedSlot: number = -1;
  
  /**
   * Create inventory display
   */
  constructor(scene: Phaser.Scene, config: Partial<InventoryConfig> = {}) {
    this.scene = scene;
    this.config = { ...DEFAULT_CONFIG, ...config };
    
    this.create();
  }
  
  /**
   * Create inventory UI
   */
  private create(): void {
    const { x, y, slotSize, slotPadding, maxSlots } = this.config;
    
    // Container
    this.container = this.scene.add.container(x, y);
    this.container.setScrollFactor(0);
    this.container.setDepth(95);
    
    // Title
    this.titleText = this.scene.add.text(0, -20, 'INVENTORY', {
      fontFamily: '"Courier New", monospace',
      fontSize: '10px',
      color: '#a0a0a0'
    });
    this.container.add(this.titleText);
    
    // Create slots
    for (let i = 0; i < maxSlots; i++) {
      this.createSlot(i);
    }
    
    // Tooltip container (hidden by default)
    this.tooltipContainer = this.scene.add.container(0, 0);
    this.tooltipContainer.setVisible(false);
    this.tooltipContainer.setDepth(200);
    
    const tooltipBg = this.scene.add.graphics();
    tooltipBg.fillStyle(0x000000, 0.9);
    tooltipBg.fillRoundedRect(0, 0, 150, 50, 5);
    this.tooltipContainer.add(tooltipBg);
    
    this.tooltipText = this.scene.add.text(10, 10, '', {
      fontFamily: '"Courier New", monospace',
      fontSize: '12px',
      color: '#ffffff',
      wordWrap: { width: 130 }
    });
    this.tooltipContainer.add(this.tooltipText);
  }
  
  /**
   * Create a single inventory slot
   */
  private createSlot(index: number): void {
    const { slotSize, slotPadding } = this.config;
    const slotX = index * (slotSize + slotPadding);
    
    // Slot container
    const slotContainer = this.scene.add.container(slotX, 0);
    slotContainer.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, slotSize, slotSize),
      Phaser.Geom.Rectangle.Contains
    );
    
    // Slot background
    const slotBg = this.scene.add.graphics();
    slotBg.fillStyle(this.config.backgroundColor, 1);
    slotBg.fillRect(0, 0, slotSize, slotSize);
    slotBg.lineStyle(1, this.config.borderColor);
    slotBg.strokeRect(0, 0, slotSize, slotSize);
    slotContainer.add(slotBg);
    this.slotGraphics.push(slotBg);
    
    // Keybind text
    if (this.config.showKeybinds) {
      const keybind = this.scene.add.text(2, 2, `${index + 1}`, {
        fontFamily: '"Courier New", monospace',
        fontSize: '8px',
        color: '#4a4a4a'
      });
      slotContainer.add(keybind);
      this.keybindTexts.push(keybind);
    }
    
    // Item icon (hidden until item is present)
    const icon = this.scene.add.text(slotSize / 2, slotSize / 2 - 4, '', {
      fontSize: '16px'
    }).setOrigin(0.5).setVisible(false);
    slotContainer.add(icon);
    this.itemIcons.push(icon);
    
    // Quantity text
    const quantity = this.scene.add.text(slotSize - 2, slotSize - 2, '', {
      fontFamily: '"Courier New", monospace',
      fontSize: '10px',
      color: '#ffffff',
      stroke: '#000000',
      strokeThickness: 2
    }).setOrigin(1, 1).setVisible(false);
    slotContainer.add(quantity);
    this.quantityTexts.push(quantity);
    
    // Interaction handlers
    slotContainer.on('pointerover', () => this.showTooltip(index));
    slotContainer.on('pointerout', () => this.hideTooltip());
    slotContainer.on('pointerdown', () => this.selectSlot(index));
    
    this.container.add(slotContainer);
    this.slots.push(slotContainer);
  }
  
  /**
   * Update inventory display
   */
  setInventory(inventory: InventorySlot[]): void {
    this.inventory = inventory;
    this.updateDisplay();
  }
  
  /**
   * Update slot displays
   */
  private updateDisplay(): void {
    const { maxSlots } = this.config;
    
    for (let i = 0; i < maxSlots; i++) {
      const slot = this.inventory[i];
      
      if (slot && slot.quantity > 0) {
        const itemDisplay = ITEM_DISPLAYS[slot.type];
        
        if (itemDisplay) {
          this.itemIcons[i]?.setText(itemDisplay.icon);
          this.itemIcons[i]?.setVisible(true);
          
          if (slot.quantity > 1) {
            this.quantityTexts[i]?.setText(`${slot.quantity}`);
            this.quantityTexts[i]?.setVisible(true);
          } else {
            this.quantityTexts[i]?.setVisible(false);
          }
        }
      } else {
        this.itemIcons[i]?.setVisible(false);
        this.quantityTexts[i]?.setVisible(false);
      }
    }
  }
  
  /**
   * Show tooltip for slot
   */
  private showTooltip(index: number): void {
    if (!this.config.showTooltips) return;
    
    const slot = this.inventory[index];
    if (!slot || slot.quantity <= 0) return;
    
    const itemDisplay = ITEM_DISPLAYS[slot.type];
    if (!itemDisplay) return;
    
    this.tooltipText.setText(`${itemDisplay.name}\n${itemDisplay.description}`);
    
    const slotX = this.config.x + index * (this.config.slotSize + this.config.slotPadding);
    this.tooltipContainer.setPosition(slotX, this.config.y - 60);
    this.tooltipContainer.setVisible(true);
  }
  
  /**
   * Hide tooltip
   */
  private hideTooltip(): void {
    this.tooltipContainer.setVisible(false);
  }
  
  /**
   * Select a slot
   */
  private selectSlot(index: number): void {
    if (this.selectedSlot >= 0) {
      this.slotGraphics[this.selectedSlot]?.clear();
      this.slotGraphics[this.selectedSlot]?.fillStyle(this.config.backgroundColor, 1);
      const slotX = this.selectedSlot * (this.config.slotSize + this.config.slotPadding);
      this.slotGraphics[this.selectedSlot]?.fillRect(0, 0, this.config.slotSize, this.config.slotSize);
      this.slotGraphics[this.selectedSlot]?.lineStyle(1, this.config.borderColor);
      this.slotGraphics[this.selectedSlot]?.strokeRect(0, 0, this.config.slotSize, this.config.slotSize);
    }
    
    this.selectedSlot = index;
    
    // Highlight selected slot
    this.slotGraphics[index]?.clear();
    this.slotGraphics[index]?.fillStyle(this.config.backgroundColor, 1);
    const slotX = index * (this.config.slotSize + this.config.slotPadding);
    this.slotGraphics[index]?.fillRect(0, 0, this.config.slotSize, this.config.slotSize);
    this.slotGraphics[index]?.lineStyle(2, this.config.selectedColor);
    this.slotGraphics[index]?.strokeRect(0, 0, this.config.slotSize, this.config.slotSize);
    
    // Emit event
    this.scene.events.emit('inventorySlotSelected', { index, item: this.inventory[index] });
  }
  
  /**
   * Use selected item
   */
  useSelectedItem(): void {
    if (this.selectedSlot < 0) return;
    
    const slot = this.inventory[this.selectedSlot];
    if (slot && slot.quantity > 0) {
      this.scene.events.emit('useItem', { 
        slotIndex: this.selectedSlot, 
        itemType: slot.type 
      });
    }
  }
  
  /**
   * Add item to display (animation)
   */
  addItemAnimation(index: number): void {
    const slot = this.slots[index];
    if (!slot) return;
    
    this.scene.tweens.add({
      targets: slot,
      scaleX: 1.2,
      scaleY: 1.2,
      duration: 100,
      yoyo: true,
      ease: 'Back.easeOut'
    });
  }
  
  /**
   * Set visibility
   */
  setVisible(visible: boolean): void {
    this.container.setVisible(visible);
  }
  
  /**
   * Set position
   */
  setPosition(x: number, y: number): void {
    this.config.x = x;
    this.config.y = y;
    this.container.setPosition(x, y);
  }
  
  /**
   * Destroy the inventory display
   */
  destroy(): void {
    this.container.destroy();
    this.tooltipContainer.destroy();
  }
}

export type { InventoryConfig };
