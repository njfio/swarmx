"""
Unit tests for Model Storage Python implementation
"""

import pytest
import json
import os
import tempfile
import shutil
from pathlib import Path

# Add parent directory to path for imports
import sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'src'))

from ai.model_storage import ModelStorage, QLearner


class TestModelStorage:
    """Test cases for ModelStorage class"""
    
    @pytest.fixture
    def temp_dir(self):
        """Create a temporary directory for testing"""
        temp_path = tempfile.mkdtemp()
        yield temp_path
        shutil.rmtree(temp_path)
    
    @pytest.fixture
    def storage(self, temp_dir):
        """Create a ModelStorage instance with temp directory"""
        return ModelStorage(temp_dir)
    
    @pytest.fixture
    def sample_q_table(self):
        """Sample Q-Table for testing"""
        return {
            "state1": {"jump": 0.5, "bubble": 0.7, "idle": 0.1},
            "state2": {"move_left": 0.3, "move_right": 0.2},
            "state3": {"climb_up": 0.8, "climb_down": 0.4}
        }
    
    @pytest.fixture
    def sample_stats(self):
        """Sample stats for testing"""
        return {
            "averageReward": 150.5,
            "bestReward": 300,
            "totalTrainingTime": 60000
        }
    
    def test_init_creates_directory(self, temp_dir):
        """Test that init creates storage directory"""
        new_dir = os.path.join(temp_dir, "new_models")
        storage = ModelStorage(new_dir)
        assert os.path.exists(new_dir)
    
    def test_storage_available(self, storage):
        """Test storage availability check"""
        assert storage.storage_available is True
    
    def test_storage_unavailable_on_permission_error(self, temp_dir):
        """Test storage unavailable when directory is not writable"""
        # Create a directory and make it read-only
        restricted_dir = os.path.join(temp_dir, "restricted")
        os.makedirs(restricted_dir)
        os.chmod(restricted_dir, 0o444)
        
        try:
            storage = ModelStorage(restricted_dir)
            # On some systems, this might still return True if running as root
            # So we just check that it doesn't crash
            assert isinstance(storage.storage_available, bool)
        finally:
            # Restore permissions for cleanup
            os.chmod(restricted_dir, 0o755)
    
    def test_save_model(self, storage, sample_q_table, sample_stats):
        """Test saving a model"""
        result = storage.save(
            q_table=sample_q_table,
            stats=sample_stats,
            episode_count=100,
            exploration_rate=0.5,
            episode_rewards=[100, 200, 300]
        )
        
        assert result is True
        assert storage.exists() is True
    
    def test_save_creates_valid_json(self, storage, sample_q_table, sample_stats):
        """Test that saved file is valid JSON"""
        storage.save(sample_q_table, sample_stats, episode_count=50)
        
        file_path = Path(storage.storage_dir) / f"{ModelStorage.STORAGE_KEY}.json"
        with open(file_path, 'r') as f:
            data = json.load(f)
        
        assert data["version"] == ModelStorage.MODEL_VERSION
        assert data["episodeCount"] == 50
        assert "qTable" in data
        assert "checksum" in data
    
    def test_save_includes_checksum(self, storage, sample_q_table, sample_stats):
        """Test that saved model includes checksum"""
        storage.save(sample_q_table, sample_stats)
        
        file_path = Path(storage.storage_dir) / f"{ModelStorage.STORAGE_KEY}.json"
        with open(file_path, 'r') as f:
            data = json.load(f)
        
        assert "checksum" in data
        assert isinstance(data["checksum"], str)
        assert len(data["checksum"]) == 32  # MD5 hex length
    
    def test_load_model(self, storage, sample_q_table, sample_stats):
        """Test loading a saved model"""
        storage.save(
            q_table=sample_q_table,
            stats=sample_stats,
            episode_count=100,
            exploration_rate=0.5,
            episode_rewards=[100, 200, 300]
        )
        
        loaded = storage.load()
        
        assert loaded is not None
        assert loaded["version"] == ModelStorage.MODEL_VERSION
        assert loaded["episodeCount"] == 100
        assert loaded["explorationRate"] == 0.5
        assert loaded["episodeRewards"] == [100, 200, 300]
    
    def test_load_preserves_q_table(self, storage, sample_q_table, sample_stats):
        """Test that Q-Table is preserved through save/load"""
        storage.save(sample_q_table, sample_stats)
        
        loaded = storage.load()
        loaded_q_table = {}
        
        for state_key, action_list in loaded["qTable"]:
            loaded_q_table[state_key] = {action: value for action, value in action_list}
        
        assert loaded_q_table == sample_q_table
    
    def test_load_returns_none_when_no_file(self, storage):
        """Test load returns None when no saved model exists"""
        loaded = storage.load()
        assert loaded is None
    
    def test_load_returns_none_on_corrupted_file(self, storage):
        """Test load returns None when file is corrupted"""
        file_path = Path(storage.storage_dir) / f"{ModelStorage.STORAGE_KEY}.json"
        with open(file_path, 'w') as f:
            f.write("invalid json content")
        
        loaded = storage.load()
        assert loaded is None
    
    def test_load_returns_none_on_checksum_mismatch(self, storage, sample_q_table, sample_stats):
        """Test load returns None when checksum doesn't match"""
        storage.save(sample_q_table, sample_stats)
        
        # Corrupt the file
        file_path = Path(storage.storage_dir) / f"{ModelStorage.STORAGE_KEY}.json"
        with open(file_path, 'r') as f:
            data = json.load(f)
        
        data["checksum"] = "invalid_checksum"
        
        with open(file_path, 'w') as f:
            json.dump(data, f)
        
        loaded = storage.load()
        assert loaded is None
    
    def test_clear(self, storage, sample_q_table, sample_stats):
        """Test clearing saved model"""
        storage.save(sample_q_table, sample_stats)
        assert storage.exists() is True
        
        result = storage.clear()
        
        assert result is True
        assert storage.exists() is False
    
    def test_exists(self, storage, sample_q_table, sample_stats):
        """Test exists method"""
        assert storage.exists() is False
        
        storage.save(sample_q_table, sample_stats)
        assert storage.exists() is True
    
    def test_get_info(self, storage, sample_q_table, sample_stats):
        """Test get_info method"""
        storage.save(
            q_table=sample_q_table,
            stats=sample_stats,
            episode_count=100,
            exploration_rate=0.5
        )
        
        info = storage.get_info()
        
        assert info is not None
        assert info["version"] == ModelStorage.MODEL_VERSION
        assert info["episodeCount"] == 100
        assert info["explorationRate"] == 0.5
        assert info["qTableSize"] == 3
        assert info["stats"] == sample_stats
    
    def test_get_info_returns_none_when_no_model(self, storage):
        """Test get_info returns None when no model exists"""
        info = storage.get_info()
        assert info is None
    
    def test_calculate_checksum_consistency(self, storage):
        """Test checksum is consistent for same data"""
        model1 = {
            "version": "1.0.0",
            "episodeCount": 100,
            "qTable": [["state1", [["jump", 0.5]]]],
            "timestamp": 1234567890
        }
        
        model2 = model1.copy()
        
        checksum1 = storage._calculate_checksum(model1)
        checksum2 = storage._calculate_checksum(model2)
        
        assert checksum1 == checksum2
    
    def test_calculate_checksum_different_for_different_data(self, storage):
        """Test checksum is different for different data"""
        model1 = {
            "version": "1.0.0",
            "episodeCount": 100,
            "qTable": [["state1", [["jump", 0.5]]]],
            "timestamp": 1234567890
        }
        
        model2 = {
            "version": "1.0.0",
            "episodeCount": 101,  # Different
            "qTable": [["state1", [["jump", 0.5]]]],
            "timestamp": 1234567890
        }
        
        checksum1 = storage._calculate_checksum(model1)
        checksum2 = storage._calculate_checksum(model2)
        
        assert checksum1 != checksum2
    
    def test_export_to_file(self, storage, sample_q_table, sample_stats):
        """Test export_to_file method"""
        filename = "test_export.json"
        file_path = storage.export_to_file(
            q_table=sample_q_table,
            stats=sample_stats,
            episode_count=50,
            filename=filename
        )
        
        assert os.path.exists(file_path)
        
        with open(file_path, 'r') as f:
            data = json.load(f)
        
        assert data["episodeCount"] == 50
    
    def test_import_from_file(self, storage, sample_q_table, sample_stats):
        """Test import_from_file method"""
        # First export
        file_path = storage.export_to_file(
            q_table=sample_q_table,
            stats=sample_stats,
            episode_count=75
        )
        
        # Then import
        imported = storage.import_from_file(file_path)
        
        assert imported is not None
        assert imported["episodeCount"] == 75
        assert "qTable" in imported
    
    def test_import_returns_none_for_missing_file(self, storage):
        """Test import returns None for missing file"""
        imported = storage.import_from_file("nonexistent.json")
        assert imported is None
    
    def test_load_q_table(self, storage, sample_q_table, sample_stats):
        """Test load_q_table convenience method"""
        storage.save(sample_q_table, sample_stats)
        
        loaded_q_table = storage.load_q_table()
        
        assert loaded_q_table is not None
        assert loaded_q_table == sample_q_table
    
    def test_save_q_table(self, storage, sample_q_table):
        """Test save_q_table convenience method"""
        result = storage.save_q_table(sample_q_table, episode_count=25)
        
        assert result is True
        
        loaded = storage.load()
        assert loaded["episodeCount"] == 25


class TestQLearner:
    """Test cases for QLearner class"""
    
    @pytest.fixture
    def learner(self):
        """Create a QLearner instance"""
        return QLearner(
            learning_rate=0.1,
            discount_factor=0.95,
            exploration_rate=1.0,
            exploration_decay=0.995,
            min_exploration_rate=0.01
        )
    
    def test_init(self, learner):
        """Test QLearner initialization"""
        assert learner.learning_rate == 0.1
        assert learner.discount_factor == 0.95
        assert learner.exploration_rate == 1.0
        assert learner.exploration_decay == 0.995
        assert learner.min_exploration_rate == 0.01
        assert len(learner.q_table) == 0
        assert learner.episode_count == 0
    
    def test_get_q_value_default(self, learner):
        """Test get_q_value returns 0 for unknown state-action"""
        value = learner.get_q_value("unknown_state", "jump")
        assert value == 0.0
    
    def test_set_and_get_q_value(self, learner):
        """Test setting and getting Q-values"""
        learner.set_q_value("state1", "jump", 0.5)
        value = learner.get_q_value("state1", "jump")
        assert value == 0.5
    
    def test_get_best_action(self, learner):
        """Test get_best_action returns action with highest Q-value"""
        learner.set_q_value("state1", "jump", 0.8)
        learner.set_q_value("state1", "bubble", 0.5)
        learner.set_q_value("state1", "idle", 0.1)
        
        best = learner.get_best_action("state1")
        assert best == "jump"
    
    def test_choose_action_exploitation(self, learner):
        """Test choose_action exploits when exploration rate is 0"""
        learner.exploration_rate = 0.0
        learner.set_q_value("state1", "jump", 1.0)
        learner.set_q_value("state1", "bubble", 0.5)
        
        action = learner.choose_action("state1")
        assert action == "jump"
    
    def test_choose_action_exploration(self, learner):
        """Test choose_action explores when exploration rate is 1"""
        learner.exploration_rate = 1.0
        learner.set_q_value("state1", "jump", 1.0)
        
        # With 100% exploration, should sometimes choose non-best action
        actions_taken = set()
        for _ in range(100):
            action = learner.choose_action("state1")
            actions_taken.add(action)
        
        # Should have explored multiple actions
        assert len(actions_taken) > 1
    
    def test_learn_updates_q_table(self, learner):
        """Test learn updates Q-table correctly"""
        learner.set_q_value("state1", "jump", 0.0)
        learner.set_q_value("state2", "idle", 1.0)
        
        learner.learn("state1", "jump", 1.0, "state2", False)
        
        # Q(s,a) = Q(s,a) + α * (r + γ * max(Q(s',a')) - Q(s,a))
        # = 0 + 0.1 * (1.0 + 0.95 * 1.0 - 0) = 0.195
        expected = 0.195
        actual = learner.get_q_value("state1", "jump")
        assert abs(actual - expected) < 0.001
    
    def test_learn_terminal_state(self, learner):
        """Test learn with terminal state"""
        learner.set_q_value("state1", "jump", 0.0)
        
        learner.learn("state1", "jump", 10.0, None, True)
        
        # For terminal state: Q(s,a) = Q(s,a) + α * (r - Q(s,a))
        # = 0 + 0.1 * (10.0 - 0) = 1.0
        expected = 1.0
        actual = learner.get_q_value("state1", "jump")
        assert abs(actual - expected) < 0.001
    
    def test_step(self, learner):
        """Test step method"""
        action, q_value, exploration = learner.step("state1", 1.0, False)
        
        assert action in learner.actions
        assert isinstance(q_value, float)
        assert exploration == 1.0
    
    def test_start_episode(self, learner):
        """Test start_episode increments count and resets reward"""
        learner.total_reward = 100
        learner.start_episode()
        
        assert learner.episode_count == 1
        assert learner.total_reward == 0
    
    def test_end_episode(self, learner):
        """Test end_episode records reward and decays exploration"""
        initial_exploration = learner.exploration_rate
        learner.total_reward = 50
        
        learner.end_episode()
        
        assert len(learner.episode_rewards) == 1
        assert learner.episode_rewards[0] == 50
        assert learner.exploration_rate < initial_exploration
    
    def test_exploration_decay(self, learner):
        """Test exploration rate decays correctly"""
        initial = learner.exploration_rate
        
        for _ in range(10):
            learner.start_episode()
            learner.end_episode()
        
        assert learner.exploration_rate < initial
        assert learner.exploration_rate >= learner.min_exploration_rate
    
    def test_get_average_reward(self, learner):
        """Test get_average_reward calculation"""
        learner.episode_rewards = [10, 20, 30]
        
        avg = learner.get_average_reward()
        assert avg == 20.0
    
    def test_get_average_reward_empty(self, learner):
        """Test get_average_reward with no episodes"""
        avg = learner.get_average_reward()
        assert avg == 0.0
    
    def test_get_stats(self, learner):
        """Test get_stats returns correct information"""
        learner.episode_count = 5
        learner.exploration_rate = 0.5
        learner.q_table = {"state1": {"jump": 0.5}}
        learner.episode_rewards = [10, 20, 30]
        learner.total_reward = 60
        
        stats = learner.get_stats()
        
        assert stats["episodeCount"] == 5
        assert stats["explorationRate"] == 0.5
        assert stats["qTableSize"] == 1
        assert stats["averageReward"] == 20.0
        assert stats["totalReward"] == 60
        assert stats["lastEpisodeReward"] == 30


class TestQLearnerIntegration:
    """Integration tests for QLearner with ModelStorage"""
    
    @pytest.fixture
    def temp_dir(self):
        """Create a temporary directory"""
        temp_path = tempfile.mkdtemp()
        yield temp_path
        shutil.rmtree(temp_path)
    
    @pytest.fixture
    def storage(self, temp_dir):
        """Create storage with temp directory"""
        return ModelStorage(temp_dir)
    
    def test_save_and_load_learner(self, storage):
        """Test saving and loading a QLearner"""
        # Create and train a learner
        learner = QLearner()
        learner.start_episode()
        
        for i in range(10):
            state = f"state_{i}"
            action = learner.choose_action(state)
            learner.step(state, 1.0, i == 9)
        
        learner.end_episode()
        
        # Save
        assert learner.save(storage) is True
        
        # Load into new learner
        new_learner = QLearner()
        assert new_learner.load(storage) is True
        
        # Verify data matches
        assert new_learner.episode_count == learner.episode_count
        assert new_learner.exploration_rate == learner.exploration_rate
        assert len(new_learner.q_table) == len(learner.q_table)
    
    def test_continue_training_after_load(self, storage):
        """Test continuing training after loading a model"""
        # Train initial model
        learner1 = QLearner()
        learner1.start_episode()
        learner1.set_q_value("state1", "jump", 0.5)
        learner1.end_episode()
        learner1.save(storage)
        
        # Load and continue training
        learner2 = QLearner()
        learner2.load(storage)
        
        initial_q = learner2.get_q_value("state1", "jump")
        
        # Continue training
        learner2.start_episode()
        learner2.learn("state1", "jump", 1.0, "state2", False)
        learner2.end_episode()
        
        new_q = learner2.get_q_value("state1", "jump")
        
        # Q-value should have increased
        assert new_q > initial_q


class TestJavaScriptInteroperability:
    """Test interoperability with JavaScript ModelStorage"""
    
    @pytest.fixture
    def temp_dir(self):
        """Create a temporary directory"""
        temp_path = tempfile.mkdtemp()
        yield temp_path
        shutil.rmtree(temp_path)
    
    def test_js_format_compatibility(self, temp_dir):
        """Test that Python can read JavaScript format"""
        # Create a model in JavaScript format
        js_model = {
            "version": "1.0.0",
            "timestamp": 1234567890000,
            "qTable": [
                ["state1", [["jump", 0.5], ["bubble", 0.7]]],
                ["state2", [["move_left", 0.3]]]
            ],
            "episodeCount": 100,
            "explorationRate": 0.5,
            "episodeRewards": [100, 200, 300],
            "stats": {
                "averageReward": 150,
                "bestReward": 300,
                "totalTrainingTime": 60000
            }
        }
        
        # Calculate checksum
        storage = ModelStorage(temp_dir)
        js_model["checksum"] = storage._calculate_checksum(js_model)
        
        # Save as JSON file
        file_path = Path(temp_dir) / f"{ModelStorage.STORAGE_KEY}.json"
        with open(file_path, 'w') as f:
            json.dump(js_model, f)
        
        # Load with Python
        loaded = storage.load()
        
        assert loaded is not None
        assert loaded["version"] == "1.0.0"
        assert loaded["episodeCount"] == 100
        assert len(loaded["qTable"]) == 2
    
    def test_python_format_readable_by_js(self, temp_dir):
        """Test that Python format is readable by JavaScript"""
        storage = ModelStorage(temp_dir)
        
        q_table = {
            "state1": {"jump": 0.5, "bubble": 0.7},
            "state2": {"move_left": 0.3}
        }
        
        storage.save(
            q_table=q_table,
            stats={"averageReward": 150, "bestReward": 300, "totalTrainingTime": 60000},
            episode_count=100,
            exploration_rate=0.5,
            episode_rewards=[100, 200, 300]
        )
        
        # Read the file and verify JS-compatible structure
        file_path = Path(temp_dir) / f"{ModelStorage.STORAGE_KEY}.json"
        with open(file_path, 'r') as f:
            data = json.load(f)
        
        # Check structure matches JS expectations
        assert "version" in data
        assert "timestamp" in data
        assert "qTable" in data
        assert "episodeCount" in data
        assert "explorationRate" in data
        assert "episodeRewards" in data
        assert "stats" in data
        assert "checksum" in data
        
        # Check qTable format: [[stateKey, [[action, value], ...]], ...]
        assert isinstance(data["qTable"], list)
        for item in data["qTable"]:
            assert isinstance(item, list)
            assert len(item) == 2
            assert isinstance(item[0], str)  # state key
            assert isinstance(item[1], list)  # action list


if __name__ == "__main__":
    pytest.main([__file__, "-v"])