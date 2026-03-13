/**
 * ExperienceReplay - Experience replay buffer for DQN training
 * 
 * Stores and samples past experiences for training the Q-network.
 * Implements a circular buffer with uniform random sampling.
 */

export interface Experience {
  state: number[];
  action: number;
  reward: number;
  nextState: number[];
  done: boolean;
}

export class ExperienceReplay {
  private buffer: Experience[];
  private capacity: number;
  private position: number;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.buffer = [];
    this.position = 0;
  }

  add(experience: Experience): void {
    if (this.buffer.length < this.capacity) {
      this.buffer.push(experience);
    } else {
      this.buffer[this.position] = experience;
    }
    this.position = (this.position + 1) % this.capacity;
  }

  sample(batchSize: number): Experience[] {
    const batch: Experience[] = [];
    const size = Math.min(batchSize, this.buffer.length);
    
    for (let i = 0; i < size; i++) {
      const index = Math.floor(Math.random() * this.buffer.length);
      batch.push(this.buffer[index]);
    }
    
    return batch;
  }

  size(): number {
    return this.buffer.length;
  }

  clear(): void {
    this.buffer = [];
    this.position = 0;
  }

  getAll(): Experience[] {
    return [...this.buffer];
  }
}

export default ExperienceReplay;
