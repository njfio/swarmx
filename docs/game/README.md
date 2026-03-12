# Pitfall+Excitebike AI Game Documentation

Welcome to the documentation for the Pitfall+Excitebike AI Game! This directory contains comprehensive documentation for the game, including mechanics, AI system, API reference, and development guides.

## Documentation Index

### 📚 Core Documentation

| Document | Description |
|----------|-------------|
| [Game Documentation](Pitfall-Excitebike-AI-Game.md) | Complete game documentation covering architecture, mechanics, AI system, and configuration |
| [API Reference](API-Reference.md) | Detailed API documentation for all classes and interfaces |

### 🚀 Getting Started

| Document | Description |
|----------|-------------|
| [Quick Start Guide](Quick-Start-Guide.md) | Step-by-step guide to install, run, and train the AI |

### 🧪 Development

| Document | Description |
|----------|-------------|
| [Testing Guide](Testing-Guide.md) | How to write and run tests, coverage requirements |

---

## Quick Links

### For Players

- [Basic Controls](Quick-Start-Guide.md#4-basic-controls)
- [Training the AI](Quick-Start-Guide.md#5-training-the-ai)
- [Monitoring Progress](Quick-Start-Guide.md#6-monitoring-ai-progress)

### For Developers

- [Architecture Overview](Pitfall-Excitebike-AI-Game.md#2-architecture)
- [AI Learning System](Pitfall-Excitebike-AI-Game.md#4-ai-learning-system)
- [Type Definitions](Pitfall-Excitebike-AI-Game.md#appendix-a-type-definitions)
- [NeuralNetwork API](API-Reference.md#1-neuralnetwork)

### For Contributors

- [Writing Tests](Testing-Guide.md#5-writing-tests)
- [Coverage Requirements](Testing-Guide.md#6-coverage)
- [CI/CD Integration](Testing-Guide.md#7-cicd-integration)

---

## Game Overview

The Pitfall+Excitebike AI Game combines elements from two classic Atari games:

- **Pitfall**: Procedurally generated terrain with hazards, treasures, and vine-swinging
- **Excitebike**: Motorcycle physics with acceleration, braking, tilting, and heat management

An AI agent learns to play using Deep Q-Network (DQN) reinforcement learning.

### Key Features

- ✅ Procedural terrain generation (ground, ramps, gaps)
- ✅ Multiple hazard types (scorpions, fire, snakes, logs)
- ✅ Collectible treasures (gold, diamonds, money bags)
- ✅ Vine swinging mechanics
- ✅ Realistic motorcycle physics
- ✅ Heat/overheat system
- ✅ Deep Q-Network AI with experience replay
- ✅ Real-time AI statistics and monitoring
- ✅ Weight persistence (save/load)

---

## Source Code Structure

```
dashboard/src/game/
├── types/
│   └── index.ts              # Type definitions
├── NeuralNetwork.ts          # AI implementation
├── PitfallExcitebikeScene.ts # Game scene
└── __tests__/                # Test files
    └── NeuralNetwork.test.ts
```

---

## Contributing

1. Read the [Testing Guide](Testing-Guide.md)
2. Write tests for new features
3. Ensure coverage targets are met
4. Follow the existing code style

---

## Version History

| Version | Date | Changes |
|---------|------|---------|
| 1.0.0 | 2026-03-09 | Initial documentation release |

---

*For questions or issues, please refer to the main project repository.*