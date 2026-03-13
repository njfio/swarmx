export default class UIScene extends Phaser.Scene {
    constructor() {
        super('UIScene');
    }

    create() {
        // This scene runs in parallel with GameScene
        // UI is handled via HTML overlay in index.html
    }
}
