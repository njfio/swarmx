"""
Model Storage - Save and Load Q-Table models to/from JSON files
Python implementation for offline training and interoperability with JavaScript version
"""

import json
import os
import time
import hashlib
from typing import Dict, List, Optional, Any, Tuple
from pathlib import Path


class ModelStorage:
    """
    Handles serialization, versioning, and storage of Q-Learning models
    Compatible with JavaScript ModelStorage implementation
    """
    
    STORAGE_KEY = "pitfall_bubble_ai_model"
    MODEL_VERSION = "1.0.0"
    
    def __init__(self, storage_dir: str = "./models"):
        """
        Initialize ModelStorage
        
        Args:
            storage_dir: Directory to store model files
        """
        self.storage_dir = Path(storage_dir)
        self.storage_dir.mkdir(parents=True, exist_ok=True)
        self.storage_available = self._check_storage_availability()
    
    def _check_storage_availability(self) -> bool:
        """Check if storage directory is accessible"""
        try:
            test_file = self.storage_dir / ".test_write"
            test_file.write_text("test")
            test_file.unlink()
            return True
        except (OSError, PermissionError) as e:
            print(f"Warning: Storage not available: {e}")
            return False
    
    def save(self, q_table: Dict[str, Dict[str, float]], 
             stats: Dict[str, Any],
             episode_count: int = 0,
             exploration_rate: float = 1.0,
             episode_rewards: List[float] = None) -> bool:
        """
        Save the AI model to JSON file
        
        Args:
            q_table: Q-Table as nested dict {state: {action: value}}
            stats: Training statistics
            episode_count: Number of episodes trained
            exploration_rate: Current exploration rate
            episode_rewards: List of rewards from recent episodes
            
        Returns:
            bool: Success status
        """
        if not self.storage_available:
            print("Error: Cannot save - storage not available")
            return False
        
        try:
            # Convert Q-Table to serializable format
            q_table_serialized = []
            for state_key, actions in q_table.items():
                action_list = [[action, value] for action, value in actions.items()]
                q_table_serialized.append([state_key, action_list])
            
            # Create model object
            model = {
                "version": self.MODEL_VERSION,
                "timestamp": int(time.time() * 1000),  # Milliseconds like JS
                "qTable": q_table_serialized,
                "episodeCount": episode_count,
                "explorationRate": exploration_rate,
                "episodeRewards": episode_rewards or [],
                "stats": {
                    "averageReward": stats.get("averageReward", 0),
                    "bestReward": stats.get("bestReward", 0),
                    "totalTrainingTime": stats.get("totalTrainingTime", 0)
                }
            }
            
            # Add checksum for integrity
            model["checksum"] = self._calculate_checksum(model)
            
            # Convert to JSON
            json_string = json.dumps(model, indent=2)
            
            # Check size
            size_in_mb = len(json_string.encode('utf-8')) / (1024 * 1024)
            if size_in_mb > 5:
                print(f"Warning: Model size ({size_in_mb:.2f}MB) exceeds recommended limit")
            
            # Save to file
            file_path = self.storage_dir / f"{self.STORAGE_KEY}.json"
            with open(file_path, 'w', encoding='utf-8') as f:
                f.write(json_string)
            
            print(f"Model saved successfully ({size_in_mb:.2f}MB, {len(q_table)} states)")
            return True
            
        except Exception as e:
            print(f"Error: Failed to save model: {e}")
            return False
    
    def load(self) -> Optional[Dict[str, Any]]:
        """
        Load the AI model from JSON file
        
        Returns:
            Dict with model data or None if not found/invalid
        """
        if not self.storage_available:
            print("Warning: Cannot load - storage not available")
            return None
        
        try:
            file_path = self.storage_dir / f"{self.STORAGE_KEY}.json"
            
            if not file_path.exists():
                print("No saved model found")
                return None
            
            with open(file_path, 'r', encoding='utf-8') as f:
                json_string = f.read()
            
            model = json.loads(json_string)
            
            # Version check
            if model.get("version") != self.MODEL_VERSION:
                print(f"Warning: Model version mismatch: {model.get('version')} vs {self.MODEL_VERSION}")
            
            # Verify checksum
            expected_checksum = model.pop("checksum", None)
            actual_checksum = self._calculate_checksum(model)
            
            if expected_checksum != actual_checksum:
                print("Error: Model checksum mismatch - data may be corrupted")
                return None
            
            print(f"Model loaded successfully ({model.get('episodeCount', 0)} episodes trained)")
            return model
            
        except json.JSONDecodeError as e:
            print(f"Error: Failed to parse model file: {e}")
            return None
        except Exception as e:
            print(f"Error: Failed to load model: {e}")
            return None
    
    def clear(self) -> bool:
        """
        Clear the saved model
        
        Returns:
            bool: Success status
        """
        if not self.storage_available:
            return False
        
        try:
            file_path = self.storage_dir / f"{self.STORAGE_KEY}.json"
            if file_path.exists():
                file_path.unlink()
                print("Saved model cleared")
            return True
        except Exception as e:
            print(f"Error: Failed to clear model: {e}")
            return False
    
    def exists(self) -> bool:
        """
        Check if a saved model exists
        
        Returns:
            bool: True if model exists
        """
        if not self.storage_available:
            return False
        file_path = self.storage_dir / f"{self.STORAGE_KEY}.json"
        return file_path.exists()
    
    def get_info(self) -> Optional[Dict[str, Any]]:
        """
        Get information about the saved model without loading it fully
        
        Returns:
            Dict with model info or None
        """
        if not self.storage_available or not self.exists():
            return None
        
        try:
            file_path = self.storage_dir / f"{self.STORAGE_KEY}.json"
            with open(file_path, 'r', encoding='utf-8') as f:
                model = json.load(f)
            
            return {
                "version": model.get("version"),
                "timestamp": model.get("timestamp"),
                "episodeCount": model.get("episodeCount"),
                "explorationRate": model.get("explorationRate"),
                "qTableSize": len(model.get("qTable", [])),
                "stats": model.get("stats")
            }
        except Exception as e:
            print(f"Error: Failed to get model info: {e}")
            return None
    
    def _calculate_checksum(self, model: Dict[str, Any]) -> str:
        """
        Calculate a simple checksum for data integrity
        
        Args:
            model: Model dictionary
            
        Returns:
            str: Hex checksum
        """
        # Create a simplified representation for hashing
        checksum_data = {
            "v": model.get("version"),
            "e": model.get("episodeCount"),
            "q": len(model.get("qTable", [])),
            "t": model.get("timestamp")
        }
        
        data_string = json.dumps(checksum_data, sort_keys=True)
        return hashlib.md5(data_string.encode('utf-8')).hexdigest()
    
    def export_to_file(self, q_table: Dict[str, Dict[str, float]], 
                      stats: Dict[str, Any],
                      episode_count: int = 0,
                      exploration_rate: float = 1.0,
                      episode_rewards: List[float] = None,
                      filename: str = None) -> str:
        """
        Export model to a specific file
        
        Args:
            q_table: Q-Table
            stats: Training statistics
            episode_count: Number of episodes
            exploration_rate: Current exploration rate
            episode_rewards: Episode rewards
            filename: Output filename (optional)
            
        Returns:
            str: Path to saved file
        """
        if filename is None:
            filename = f"ai_model_episode_{episode_count}.json"
        
        # Convert Q-Table
        q_table_serialized = []
        for state_key, actions in q_table.items():
            action_list = [[action, value] for action, value in actions.items()]
            q_table_serialized.append([state_key, action_list])
        
        model = {
            "version": self.MODEL_VERSION,
            "timestamp": int(time.time() * 1000),
            "qTable": q_table_serialized,
            "episodeCount": episode_count,
            "explorationRate": exploration_rate,
            "episodeRewards": episode_rewards or [],
            "stats": stats
        }
        
        file_path = self.storage_dir / filename
        with open(file_path, 'w', encoding='utf-8') as f:
            json.dump(model, f, indent=2)
        
        print(f"Model exported to {file_path}")
        return str(file_path)
    
    def import_from_file(self, file_path: str) -> Optional[Dict[str, Any]]:
        """
        Import model from a JSON file
        
        Args:
            file_path: Path to model file
            
        Returns:
            Dict with model data or None
        """
        try:
            path = Path(file_path)
            if not path.exists():
                print(f"Error: File not found: {file_path}")
                return None
            
            with open(path, 'r', encoding='utf-8') as f:
                model = json.load(f)
            
            # Validate structure
            if "qTable" not in model or "version" not in model:
                print("Error: Invalid model file format")
                return None
            
            return model
            
        except json.JSONDecodeError as e:
            print(f"Error: Failed to parse model file: {e}")
            return None
        except Exception as e:
            print(f"Error: Failed to import model: {e}")
            return None
    
    def load_q_table(self) -> Optional[Dict[str, Dict[str, float]]]:
        """
        Load and convert Q-Table to Python dict format
        
        Returns:
            Dict: Q-Table as {state: {action: value}}
        """
        model = self.load()
        if model is None:
            return None
        
        q_table = {}
        for state_key, action_list in model.get("qTable", []):
            q_table[state_key] = {action: value for action, value in action_list}
        
        return q_table
    
    def save_q_table(self, q_table: Dict[str, Dict[str, float]], 
                    episode_count: int = 0) -> bool:
        """
        Convenience method to save just the Q-Table with defaults
        
        Args:
            q_table: Q-Table to save
            episode_count: Number of episodes
            
        Returns:
            bool: Success status
        """
        return self.save(
            q_table=q_table,
            stats={"averageReward": 0, "bestReward": 0, "totalTrainingTime": 0},
            episode_count=episode_count
        )


class QLearner:
    """
    Simple Q-Learning implementation for Python
    Compatible with JavaScript QLearner
    """
    
    def __init__(self, learning_rate: float = 0.1, discount_factor: float = 0.95,
                 exploration_rate: float = 1.0, exploration_decay: float = 0.995,
                 min_exploration_rate: float = 0.01):
        self.learning_rate = learning_rate
        self.discount_factor = discount_factor
        self.exploration_rate = exploration_rate
        self.exploration_decay = exploration_decay
        self.min_exploration_rate = min_exploration_rate
        
        self.q_table: Dict[str, Dict[str, float]] = {}
        self.actions = ['idle', 'move_left', 'move_right', 'jump', 'bubble', 'climb_up', 'climb_down']
        
        self.episode_count = 0
        self.total_reward = 0.0
        self.episode_rewards: List[float] = []
        self.last_state: Optional[str] = None
        self.last_action: Optional[str] = None
    
    def get_q_value(self, state_key: str, action: str) -> float:
        """Get Q-Value for a state-action pair"""
        if state_key not in self.q_table:
            return 0.0
        return self.q_table[state_key].get(action, 0.0)
    
    def set_q_value(self, state_key: str, action: str, value: float):
        """Set Q-Value for a state-action pair"""
        if state_key not in self.q_table:
            self.q_table[state_key] = {}
        self.q_table[state_key][action] = value
    
    def get_best_action(self, state_key: str) -> str:
        """Get the best action for a given state (exploitation)"""
        best_action = self.actions[0]
        best_value = self.get_q_value(state_key, best_action)
        
        for action in self.actions:
            value = self.get_q_value(state_key, action)
            if value > best_value:
                best_value = value
                best_action = action
        
        return best_action
    
    def choose_action(self, state_key: str) -> str:
        """Choose an action using epsilon-greedy policy"""
        import random
        
        if random.random() < self.exploration_rate:
            return random.choice(self.actions)
        
        return self.get_best_action(state_key)
    
    def learn(self, state_key: str, action: str, reward: float, 
              next_state_key: Optional[str], done: bool):
        """Update Q-Table based on experience"""
        current_q = self.get_q_value(state_key, action)
        
        if done:
            target_q = reward
        else:
            max_next_q = max([self.get_q_value(next_state_key, a) for a in self.actions])
            target_q = reward + self.discount_factor * max_next_q
        
        new_q = current_q + self.learning_rate * (target_q - current_q)
        self.set_q_value(state_key, action, new_q)
        
        self.total_reward += reward
        return new_q
    
    def step(self, state_key: str, reward: float, done: bool) -> Tuple[str, float, float]:
        """Process a single step of learning"""
        if self.last_state is not None and self.last_action is not None:
            self.learn(self.last_state, self.last_action, reward, state_key, done)
        
        action = self.choose_action(state_key)
        q_value = self.get_q_value(state_key, action)
        
        self.last_state = state_key
        self.last_action = action
        
        return action, q_value, self.exploration_rate
    
    def start_episode(self):
        """Start a new episode"""
        self.last_state = None
        self.last_action = None
        self.total_reward = 0.0
        self.episode_count += 1
    
    def end_episode(self):
        """End the current episode"""
        self.episode_rewards.append(self.total_reward)
        
        if len(self.episode_rewards) > 100:
            self.episode_rewards.pop(0)
        
        self.exploration_rate = max(
            self.min_exploration_rate,
            self.exploration_rate * self.exploration_decay
        )
    
    def get_average_reward(self) -> float:
        """Get average reward over recent episodes"""
        if not self.episode_rewards:
            return 0.0
        return sum(self.episode_rewards) / len(self.episode_rewards)
    
    def get_stats(self) -> Dict[str, Any]:
        """Get training statistics"""
        return {
            "episodeCount": self.episode_count,
            "explorationRate": self.exploration_rate,
            "qTableSize": len(self.q_table),
            "averageReward": self.get_average_reward(),
            "totalReward": self.total_reward,
            "lastEpisodeReward": self.episode_rewards[-1] if self.episode_rewards else 0
        }
    
    def save(self, storage: ModelStorage) -> bool:
        """Save the current model"""
        return storage.save(
            q_table=self.q_table,
            stats={
                "averageReward": self.get_average_reward(),
                "bestReward": max(self.episode_rewards) if self.episode_rewards else 0,
                "totalTrainingTime": 0  # Would need to track this separately
            },
            episode_count=self.episode_count,
            exploration_rate=self.exploration_rate,
            episode_rewards=self.episode_rewards
        )
    
    def load(self, storage: ModelStorage) -> bool:
        """Load a saved model"""
        model = storage.load()
        if model is None:
            return False
        
        # Load Q-Table
        self.q_table = {}
        for state_key, action_list in model.get("qTable", []):
            self.q_table[state_key] = {action: value for action, value in action_list}
        
        self.episode_count = model.get("episodeCount", 0)
        self.exploration_rate = model.get("explorationRate", 1.0)
        self.episode_rewards = model.get("episodeRewards", [])
        
        return True


# Example usage and testing
if __name__ == "__main__":
    print("=" * 60)
    print("Model Storage - Python Implementation Test")
    print("=" * 60)
    print()
    
    # Create storage
    storage = ModelStorage("./test_models")
    
    # Create a simple Q-Learner
    learner = QLearner()
    
    # Simulate some training
    print("Simulating 10 training episodes...")
    for episode in range(10):
        learner.start_episode()
        
        # Simple grid world simulation
        for step in range(20):
            state = f"state_{episode}_{step}"
            action = learner.choose_action(state)
            reward = 1.0 if action == "jump" else -0.1
            done = (step == 19)
            
            next_state = f"state_{episode}_{step + 1}" if not done else None
            learner.step(state, reward, done)
        
        learner.end_episode()
    
    print(f"Training complete: {learner.episode_count} episodes")
    print(f"Q-Table size: {len(learner.q_table)} states")
    print()
    
    # Save model
    print("Saving model...")
    success = learner.save(storage)
    print(f"Save result: {success}")
    print()
    
    # Load model
    print("Loading model...")
    new_learner = QLearner()
    success = new_learner.load(storage)
    print(f"Load result: {success}")
    print(f"Loaded episodes: {new_learner.episode_count}")
    print(f"Loaded Q-Table size: {len(new_learner.q_table)}")
    print()
    
    # Test interoperability with JavaScript format
    print("Testing JavaScript interoperability...")
    js_model = storage.load()
    if js_model:
        print(f"Model version: {js_model['version']}")
        print(f"Q-Table format: {len(js_model['qTable'])} entries")
        print(f"First entry: {js_model['qTable'][0] if js_model['qTable'] else 'N/A'}")
    
    print()
    print("=" * 60)
    print("Test Complete!")
    print("=" * 60)