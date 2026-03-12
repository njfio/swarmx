/**
 * Experience for Q-learning
 */
export interface Experience {
  state: number[];
  action: number;
  reward: number;
  nextState: number[];
  done: boolean;
}

/**
 * Experience replay buffer for Q-learning
 */
export class ExperienceReplay {
  private buffer: Experience[] = [];
  private maxSize: number;

  constructor(maxSize: number = 10000) {
    this.maxSize = maxSize;
  }

  add(experience: Experience): void {
    this.buffer.push(experience);
    if (this.buffer.length > this.maxSize) {
      this.buffer.shift(); // Remove oldest experience
    }
  }

  sample(batchSize: number): Experience[] {
    if (this.buffer.length < batchSize) {
      return [...this.buffer];
    }

    const samples: Experience[] = [];
    const indices = new Set<number>();

    while (indices.size < Math.min(batchSize, this.buffer.length)) {
      const index = Math.floor(Math.random() * this.buffer.length);
      indices.add(index);
    }

    for (const index of indices) {
      samples.push(this.buffer[index]);
    }

    return samples;
  }

  size(): number {
    return this.buffer.length;
  }

  clear(): void {
    this.buffer = [];
  }

  getAll(): Experience[] {
    return [...this.buffer];
  }
}

/**
 * AI Statistics for tracking performance
 */
export interface AIStats {
  generation: number;
  bestScore: number;
  gamesPlayed: number;
  averageScore: number;
  explorationRate: number;
  totalExperiences: number;
  trainingSteps: number;
}

/**
 * Enhanced Neural Network for game AI with Q-learning
 * Uses feedforward architecture with ReLU activation and improved training
 */
export class NeuralNetwork {
  private inputSize: number;
  private hiddenSize: number;
  private outputSize: number;
  
  // Weights and biases
  private weightsIH: number[][] = []; // Input to Hidden
  private weightsHO: number[][] = []; // Hidden to Output
  private biasH: number[] = [];
  private biasO: number[] = [];
  
  // Learning rate
  private learningRate: number = 0.001;
  
  // Momentum for training
  private momentum: number = 0.9;
  private weightsIHDelta: number[][] = [];
  private weightsHODelta: number[][] = [];
  private biasHDelta: number[] = [];
  private biasODelta: number[] = [];

  // Q-learning parameters
  private gamma: number = 0.95; // Discount factor
  private tau: number = 0.005; // Soft update parameter for target network

  constructor(inputSize: number, hiddenSize: number, outputSize: number) {
    this.inputSize = inputSize;
    this.hiddenSize = hiddenSize;
    this.outputSize = outputSize;
    
    this.initializeWeights();
  }

  private initializeWeights() {
    // Initialize input-to-hidden weights with Xavier initialization
    this.weightsIH = [];
    this.weightsIHDelta = [];
    for (let i = 0; i < this.hiddenSize; i++) {
      this.weightsIH[i] = [];
      this.weightsIHDelta[i] = [];
      for (let j = 0; j < this.inputSize; j++) {
        this.weightsIH[i][j] = (Math.random() - 0.5) * 2 * Math.sqrt(2 / (this.inputSize + this.hiddenSize));
        this.weightsIHDelta[i][j] = 0;
      }
    }
    
    // Initialize hidden-to-output weights
    this.weightsHO = [];
    this.weightsHODelta = [];
    for (let i = 0; i < this.outputSize; i++) {
      this.weightsHO[i] = [];
      this.weightsHODelta[i] = [];
      for (let j = 0; j < this.hiddenSize; j++) {
        this.weightsHO[i][j] = (Math.random() - 0.5) * 2 * Math.sqrt(2 / (this.hiddenSize + this.outputSize));
        this.weightsHODelta[i][j] = 0;
      }
    }
    
    // Initialize biases
    this.biasH = new Array(this.hiddenSize).fill(0).map(() => (Math.random() - 0.5) * 0.1);
    this.biasHDelta = new Array(this.hiddenSize).fill(0);
    this.biasO = new Array(this.outputSize).fill(0).map(() => (Math.random() - 0.5) * 0.1);
    this.biasODelta = new Array(this.outputSize).fill(0);
  }

  /**
   * ReLU activation function
   */
  private relu(x: number): number {
    return Math.max(0, x);
  }

  /**
   * Derivative of ReLU
   */
  private reluDerivative(x: number): number {
    return x > 0 ? 1 : 0;
  }

  /**
   * Clamp value to prevent NaN
   */
  private clamp(value: number, min: number, max: number): number {
    if (isNaN(value) || !isFinite(value)) {
      return 0;
    }
    return Math.max(min, Math.min(max, value));
  }

  /**
   * Forward pass through the network
   */
  forward(inputs: number[]): number[] {
    // Ensure input size matches
    if (inputs.length !== this.inputSize) {
      const paddedInputs = new Array(this.inputSize).fill(0);
      for (let i = 0; i < Math.min(inputs.length, this.inputSize); i++) {
        paddedInputs[i] = this.clamp(inputs[i], -10, 10);
      }
      inputs = paddedInputs;
    }
    
    // Calculate hidden layer with ReLU
    const hidden: number[] = [];
    const hiddenRaw: number[] = [];
    for (let i = 0; i < this.hiddenSize; i++) {
      let sum = this.biasH[i];
      for (let j = 0; j < this.inputSize; j++) {
        sum += inputs[j] * this.weightsIH[i][j];
      }
      sum = this.clamp(sum, -100, 100);
      hiddenRaw.push(sum);
      hidden.push(this.relu(sum));
    }
    
    // Calculate output layer (linear for Q-values)
    const outputs: number[] = [];
    for (let i = 0; i < this.outputSize; i++) {
      let sum = this.biasO[i];
      for (let j = 0; j < this.hiddenSize; j++) {
        sum += hidden[j] * this.weightsHO[i][j];
      }
      outputs.push(this.clamp(sum, -1000, 1000));
    }
    
    return outputs;
  }

  /**
   * Batch prediction for multiple states
   */
  predictBatch(states: number[][]): number[][] {
    return states.map(state => this.forward(state));
  }

  /**
   * Train the network using backpropagation with momentum
   */
  train(inputs: number[], targetOutputs: number[]) {
    // Ensure input size matches
    if (inputs.length !== this.inputSize) {
      const paddedInputs = new Array(this.inputSize).fill(0);
      for (let i = 0; i < Math.min(inputs.length, this.inputSize); i++) {
        paddedInputs[i] = this.clamp(inputs[i], -10, 10);
      }
      inputs = paddedInputs;
    }
    
    // Forward pass
    const hidden: number[] = [];
    const hiddenRaw: number[] = [];
    for (let i = 0; i < this.hiddenSize; i++) {
      let sum = this.biasH[i];
      for (let j = 0; j < this.inputSize; j++) {
        sum += inputs[j] * this.weightsIH[i][j];
      }
      sum = this.clamp(sum, -100, 100);
      hiddenRaw.push(sum);
      hidden.push(this.relu(sum));
    }
    
    const outputs: number[] = [];
    for (let i = 0; i < this.outputSize; i++) {
      let sum = this.biasO[i];
      for (let j = 0; j < this.hiddenSize; j++) {
        sum += hidden[j] * this.weightsHO[i][j];
      }
      outputs.push(this.clamp(sum, -1000, 1000));
    }
    
    // Calculate output errors
    const outputErrors: number[] = [];
    for (let i = 0; i < this.outputSize; i++) {
      outputErrors.push(targetOutputs[i] - outputs[i]);
    }
    
    // Calculate hidden layer errors
    const hiddenErrors: number[] = [];
    for (let j = 0; j < this.hiddenSize; j++) {
      let error = 0;
      for (let i = 0; i < this.outputSize; i++) {
        error += outputErrors[i] * this.weightsHO[i][j];
      }
      hiddenErrors.push(error * this.reluDerivative(hiddenRaw[j]));
    }
    
    // Update hidden-to-output weights with momentum
    for (let i = 0; i < this.outputSize; i++) {
      for (let j = 0; j < this.hiddenSize; j++) {
        const delta = this.learningRate * outputErrors[i] * hidden[j] + this.momentum * this.weightsHODelta[i][j];
        this.weightsHO[i][j] = this.clamp(this.weightsHO[i][j] + delta, -10, 10);
        this.weightsHODelta[i][j] = delta;
      }
      const biasDelta = this.learningRate * outputErrors[i] + this.momentum * this.biasODelta[i];
      this.biasO[i] = this.clamp(this.biasO[i] + biasDelta, -10, 10);
      this.biasODelta[i] = biasDelta;
    }
    
    // Update input-to-hidden weights with momentum
    for (let j = 0; j < this.hiddenSize; j++) {
      for (let k = 0; k < this.inputSize; k++) {
        const delta = this.learningRate * hiddenErrors[j] * inputs[k] + this.momentum * this.weightsIHDelta[j][k];
        this.weightsIH[j][k] = this.clamp(this.weightsIH[j][k] + delta, -10, 10);
        this.weightsIHDelta[j][k] = delta;
      }
      const biasDelta = this.learningRate * hiddenErrors[j] + this.momentum * this.biasHDelta[j];
      this.biasH[j] = this.clamp(this.biasH[j] + biasDelta, -10, 10);
      this.biasHDelta[j] = biasDelta;
    }
  }

  /**
   * Q-learning training on a batch of experiences
   */
  trainOnBatch(experiences: Experience[], targetNetwork: NeuralNetwork): number {
    if (experiences.length === 0) return 0;

    let totalLoss = 0;

    for (const experience of experiences) {
      const { state, action, reward, nextState, done } = experience;

      // Get current Q-values
      const currentQ = this.forward(state);

      // Get target Q-value using target network
      let targetValue: number;
      if (done) {
        targetValue = reward;
      } else {
        const nextQ = targetNetwork.forward(nextState);
        const maxNextQ = Math.max(...nextQ);
        targetValue = reward + this.gamma * maxNextQ;
      }

      // Create target Q-values (only update the action taken)
      const targetQ = [...currentQ];
      targetQ[action] = targetValue;

      // Calculate loss for monitoring
      totalLoss += Math.pow(targetValue - currentQ[action], 2);

      // Train network
      this.train(state, targetQ);
    }

    return totalLoss / experiences.length;
  }

  /**
   * Copy weights from another network (for target network)
   */
  copyWeightsFrom(source: NeuralNetwork): void {
    this.weightsIH = source.weightsIH.map(row => [...row]);
    this.weightsHO = source.weightsHO.map(row => [...row]);
    this.biasH = [...source.biasH];
    this.biasO = [...source.biasO];
  }

  /**
   * Soft update weights from another network
   * θ_target = τ*θ_online + (1-τ)*θ_target
   */
  softUpdate(source: NeuralNetwork, tau: number = this.tau): void {
    for (let i = 0; i < this.weightsIH.length; i++) {
      for (let j = 0; j < this.weightsIH[i].length; j++) {
        this.weightsIH[i][j] = tau * source.weightsIH[i][j] + (1 - tau) * this.weightsIH[i][j];
      }
    }

    for (let i = 0; i < this.weightsHO.length; i++) {
      for (let j = 0; j < this.weightsHO[i].length; j++) {
        this.weightsHO[i][j] = tau * source.weightsHO[i][j] + (1 - tau) * this.weightsHO[i][j];
      }
    }

    for (let i = 0; i < this.biasH.length; i++) {
      this.biasH[i] = tau * source.biasH[i] + (1 - tau) * this.biasH[i];
    }

    for (let i = 0; i < this.biasO.length; i++) {
      this.biasO[i] = tau * source.biasO[i] + (1 - tau) * this.biasO[i];
    }
  }

  /**
   * Train on a single experience using Q-learning
   */
  trainQ(state: number[], action: number, reward: number, nextState: number[], done: boolean, targetNetwork: NeuralNetwork): number {
    const experiences: Experience[] = [{
      state,
      action,
      reward,
      nextState,
      done
    }];
    return this.trainOnBatch(experiences, targetNetwork);
  }

  /**
   * Simple training with single output (for Q-learning)
   */
  trainSingle(inputs: number[], action: number, reward: number) {
    const outputs = this.forward(inputs);
    const targets = [...outputs];
    targets[action] = reward;
    this.train(inputs, targets);
  }

  /**
   * Get current weights for serialization
   */
  getWeights(): {
    weightsIH: number[][];
    weightsHO: number[][];
    biasH: number[];
    biasO: number[];
  } {
    return {
      weightsIH: this.weightsIH.map(row => [...row]),
      weightsHO: this.weightsHO.map(row => [...row]),
      biasH: [...this.biasH],
      biasO: [...this.biasO]
    };
  }

  /**
   * Set weights from serialized data
   */
  setWeights(weights: {
    weightsIH: number[][];
    weightsHO: number[][];
    biasH: number[];
    biasO: number[];
  }) {
    this.weightsIH = weights.weightsIH;
    this.weightsHO = weights.weightsHO;
    this.biasH = weights.biasH;
    this.biasO = weights.biasO;
  }

  /**
   * Save weights to localStorage
   */
  saveToStorage(key: string = 'neural_network_weights'): void {
    const weights = this.getWeights();
    const data = JSON.stringify({
      version: 1,
      architecture: {
        inputSize: this.inputSize,
        hiddenSize: this.hiddenSize,
        outputSize: this.outputSize
      },
      weights,
      timestamp: Date.now()
    });
    try {
      localStorage.setItem(key, data);
    } catch (e) {
      console.warn('Failed to save weights to localStorage:', e);
    }
  }

  /**
   * Load weights from localStorage
   */
  loadFromStorage(key: string = 'neural_network_weights'): boolean {
    try {
      const data = localStorage.getItem(key);
      if (!data) return false;

      const parsed = JSON.parse(data);
      
      // Validate architecture matches
      if (parsed.architecture.inputSize !== this.inputSize ||
          parsed.architecture.hiddenSize !== this.hiddenSize ||
          parsed.architecture.outputSize !== this.outputSize) {
        console.warn('Architecture mismatch when loading weights');
        return false;
      }

      this.setWeights(parsed.weights);
      return true;
    } catch (e) {
      console.warn('Failed to load weights from localStorage:', e);
      return false;
    }
  }

  /**
   * Export weights as JSON string
   */
  exportWeights(): string {
    return JSON.stringify({
      version: 1,
      architecture: {
        inputSize: this.inputSize,
        hiddenSize: this.hiddenSize,
        outputSize: this.outputSize
      },
      weights: this.getWeights(),
      timestamp: Date.now()
    });
  }

  /**
   * Import weights from JSON string
   */
  importWeights(jsonString: string): boolean {
    try {
      const parsed = JSON.parse(jsonString);
      
      // Validate architecture matches
      if (parsed.architecture.inputSize !== this.inputSize ||
          parsed.architecture.hiddenSize !== this.hiddenSize ||
          parsed.architecture.outputSize !== this.outputSize) {
        console.warn('Architecture mismatch when importing weights');
        return false;
      }

      this.setWeights(parsed.weights);
      return true;
    } catch (e) {
      console.warn('Failed to import weights:', e);
      return false;
    }
  }

  /**
   * Mutate weights for genetic algorithm
   */
  mutate(rate: number = 0.1) {
    const mutateValue = (val: number) => {
      if (Math.random() < rate) {
        return val + (Math.random() - 0.5) * 0.5;
      }
      return val;
    };
    
    for (let i = 0; i < this.weightsIH.length; i++) {
      for (let j = 0; j < this.weightsIH[i].length; j++) {
        this.weightsIH[i][j] = mutateValue(this.weightsIH[i][j]);
      }
    }
    
    for (let i = 0; i < this.weightsHO.length; i++) {
      for (let j = 0; j < this.weightsHO[i].length; j++) {
        this.weightsHO[i][j] = mutateValue(this.weightsHO[i][j]);
      }
    }
    
    for (let i = 0; i < this.biasH.length; i++) {
      this.biasH[i] = mutateValue(this.biasH[i]);
    }
    
    for (let i = 0; i < this.biasO.length; i++) {
      this.biasO[i] = mutateValue(this.biasO[i]);
    }
  }

  /**
   * Create a copy of this network
   */
  clone(): NeuralNetwork {
    const clone = new NeuralNetwork(this.inputSize, this.hiddenSize, this.outputSize);
    clone.setWeights(this.getWeights());
    return clone;
  }

  /**
   * Get network architecture info
   */
  getArchitecture(): { inputSize: number; hiddenSize: number; outputSize: number } {
    return {
      inputSize: this.inputSize,
      hiddenSize: this.hiddenSize,
      outputSize: this.outputSize
    };
  }

  /**
   * Set learning rate
   */
  setLearningRate(lr: number): void {
    this.learningRate = this.clamp(lr, 0.0001, 1);
  }

  /**
   * Set discount factor (gamma)
   */
  setGamma(gamma: number): void {
    this.gamma = this.clamp(gamma, 0, 1);
  }

  /**
   * Get discount factor
   */
  getGamma(): number {
    return this.gamma;
  }
}
