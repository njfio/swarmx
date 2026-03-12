/**
 * NeuralNetwork - Custom lightweight neural network implementation in pure JavaScript
 */

export class NeuralNetwork {
  /**
   * @param {number[]} layerSizes - Array of layer sizes [input, hidden1, hidden2, ..., output]
   */
  constructor(layerSizes) {
    this.layerSizes = layerSizes;
    this.weights = [];
    this.biases = [];
    
    // Initialize weights and biases
    for (let i = 0; i < layerSizes.length - 1; i++) {
      const rows = layerSizes[i + 1];
      const cols = layerSizes[i];
      
      // Xavier initialization
      const scale = Math.sqrt(2.0 / (layerSizes[i] + layerSizes[i + 1]));
      
      this.weights.push(this.randomMatrix(rows, cols, scale));
      this.biases.push(new Float32Array(rows).fill(0));
    }
  }

  /**
   * Create a random matrix with given scale
   * @param {number} rows - Number of rows
   * @param {number} cols - Number of columns
   * @param {number} scale - Scaling factor
   * @returns {Float32Array[]} Matrix
   */
  randomMatrix(rows, cols, scale) {
    const matrix = [];
    for (let i = 0; i < rows; i++) {
      const row = new Float32Array(cols);
      for (let j = 0; j < cols; j++) {
        row[j] = (Math.random() * 2 - 1) * scale;
      }
      matrix.push(row);
    }
    return matrix;
  }

  /**
   * ReLU activation function
   * @param {number} x - Input value
   * @returns {number} Activated value
   */
  relu(x) {
    return Math.max(0, x);
  }

  /**
   * ReLU derivative
   * @param {number} x - Input value
   * @returns {number} Derivative
   */
  reluDerivative(x) {
    return x > 0 ? 1 : 0;
  }

  /**
   * Forward pass through the network
   * @param {Float32Array|number[]} input - Input vector
   * @returns {Float32Array} Output activations
   */
  forward(input) {
    let activation = new Float32Array(input);
    this.activations = [activation];
    this.zValues = [];

    for (let i = 0; i < this.weights.length; i++) {
      const z = new Float32Array(this.layerSizes[i + 1]);
      
      // Matrix multiplication + bias
      for (let j = 0; j < this.weights[i].length; j++) {
        let sum = this.biases[i][j];
        for (let k = 0; k < activation.length; k++) {
          sum += this.weights[i][j][k] * activation[k];
        }
        z[j] = sum;
      }
      
      this.zValues.push(z);
      
      // Apply activation (ReLU for hidden layers, linear for output)
      if (i < this.weights.length - 1) {
        activation = new Float32Array(z.length);
        for (let j = 0; j < z.length; j++) {
          activation[j] = this.relu(z[j]);
        }
      } else {
        // Output layer - no activation (for Q-values)
        activation = new Float32Array(z);
      }
      
      this.activations.push(activation);
    }

    return activation;
  }

  /**
   * Backward pass and weight update
   * @param {Float32Array} target - Target Q-values
   * @param {number} learningRate - Learning rate
   * @returns {number} Loss value
   */
  backward(target, learningRate = 0.001) {
    const output = this.activations[this.activations.length - 1];
    
    // Calculate output error (MSE gradient)
    let delta = new Float32Array(output.length);
    let loss = 0;
    for (let i = 0; i < output.length; i++) {
      const error = output[i] - target[i];
      delta[i] = error;
      loss += error * error;
    }
    loss /= output.length;

    // Backpropagate through layers
    for (let i = this.weights.length - 1; i >= 0; i--) {
      const prevActivation = this.activations[i];
      const newDelta = new Float32Array(this.layerSizes[i]);

      // Update weights and biases
      for (let j = 0; j < this.weights[i].length; j++) {
        // Update bias
        this.biases[i][j] -= learningRate * delta[j];

        // Update weights
        for (let k = 0; k < this.weights[i][j].length; k++) {
          const gradient = delta[j] * prevActivation[k];
          this.weights[i][j][k] -= learningRate * gradient;
          
          // Propagate delta to previous layer
          if (i > 0) {
            newDelta[k] += delta[j] * this.weights[i][j][k];
          }
        }
      }

      // Apply ReLU derivative for hidden layers
      if (i > 0) {
        const z = this.zValues[i - 1];
        for (let j = 0; j < newDelta.length; j++) {
          newDelta[j] *= this.reluDerivative(z[j]);
        }
      }

      delta = newDelta;
    }

    return loss;
  }

  /**
   * Train on a single sample
   * @param {Float32Array} input - Input state
   * @param {number} action - Action taken
   * @param {number} targetQ - Target Q-value for the action
   * @param {number} learningRate - Learning rate
   * @returns {number} Loss
   */
  trainSingle(input, action, targetQ, learningRate = 0.001) {
    // Forward pass
    const output = this.forward(input);
    
    // Create target vector (only update the taken action)
    const target = new Float32Array(output);
    target[action] = targetQ;
    
    // Backward pass
    return this.backward(target, learningRate);
  }

  /**
   * Predict Q-values for a state
   * @param {Float32Array|number[]} state - Input state
   * @returns {Float32Array} Q-values for each action
   */
  predict(state) {
    return this.forward(state);
  }

  /**
   * Get the action with highest Q-value
   * @param {Float32Array|number[]} state - Input state
   * @returns {number} Best action index
   */
  getBestAction(state) {
    const qValues = this.predict(state);
    let bestAction = 0;
    let bestValue = qValues[0];
    
    for (let i = 1; i < qValues.length; i++) {
      if (qValues[i] > bestValue) {
        bestValue = qValues[i];
        bestAction = i;
      }
    }
    
    return bestAction;
  }

  /**
   * Create a deep copy of this network
   * @returns {NeuralNetwork} Cloned network
   */
  copy() {
    const clone = new NeuralNetwork(this.layerSizes);
    
    for (let i = 0; i < this.weights.length; i++) {
      for (let j = 0; j < this.weights[i].length; j++) {
        for (let k = 0; k < this.weights[i][j].length; k++) {
          clone.weights[i][j][k] = this.weights[i][j][k];
        }
      }
      for (let j = 0; j < this.biases[i].length; j++) {
        clone.biases[i][j] = this.biases[i][j];
      }
    }
    
    return clone;
  }

  /**
   * Serialize network to JSON
   * @returns {Object} Serialized network
   */
  save() {
    return {
      layerSizes: [...this.layerSizes],
      weights: this.weights.map(w => w.map(row => Array.from(row))),
      biases: this.biases.map(b => Array.from(b))
    };
  }

  /**
   * Load network from serialized data
   * @param {Object} data - Serialized network data
   */
  load(data) {
    if (!data || !data.layerSizes || !data.weights || !data.biases) {
      throw new Error('Invalid network data');
    }
    
    this.layerSizes = data.layerSizes;
    this.weights = data.weights.map(w => w.map(row => new Float32Array(row)));
    this.biases = data.biases.map(b => new Float32Array(b));
  }

  /**
   * Soft update weights toward target network
   * @param {NeuralNetwork} target - Target network
   * @param {number} tau - Interpolation factor (0-1)
   */
  softUpdate(target, tau = 0.001) {
    for (let i = 0; i < this.weights.length; i++) {
      for (let j = 0; j < this.weights[i].length; j++) {
        for (let k = 0; k < this.weights[i][j].length; k++) {
          this.weights[i][j][k] = 
            (1 - tau) * this.weights[i][j][k] + tau * target.weights[i][j][k];
        }
      }
      for (let j = 0; j < this.biases[i].length; j++) {
        this.biases[i][j] = 
          (1 - tau) * this.biases[i][j] + tau * target.biases[i][j];
      }
    }
  }

  /**
   * Get network statistics
   * @returns {Object} Network stats
   */
  getStats() {
    let totalParams = 0;
    let totalWeights = 0;
    let totalBiases = 0;
    
    for (let i = 0; i < this.weights.length; i++) {
      totalWeights += this.weights[i].length * this.weights[i][0].length;
      totalBiases += this.biases[i].length;
    }
    totalParams = totalWeights + totalBiases;
    
    return {
      layers: this.layerSizes.length,
      layerSizes: [...this.layerSizes],
      totalParams,
      totalWeights,
      totalBiases
    };
  }
}
