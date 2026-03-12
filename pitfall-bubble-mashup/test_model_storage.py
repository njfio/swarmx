#!/usr/bin/env python3
"""
Quick test script for Model Storage Python implementation
"""

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'src'))

from ai.model_storage import ModelStorage, QLearner
import tempfile
import shutil

def test_basic_save_load():
    """Test basic save and load functionality"""
    print("Testing basic save/load...")
    
    # Create temp directory
    temp_dir = tempfile.mkdtemp()
    
    try:
        storage = ModelStorage(temp_dir)
        
        # Create sample Q-Table
        q_table = {
            "state1": {"jump": 0.5, "bubble": 0.7},
            "state2": {"move_left": 0.3}
        }
        
        stats = {
            "averageReward": 150.5,
            "bestReward": 300,
            "totalTrainingTime": 60000
        }
        
        # Save
        result = storage.save(
            q_table=q_table,
            stats=stats,
            episode_count=100,
            exploration_rate=0.5,
            episode_rewards=[100, 200, 300]
        )
        
        assert result == True, "Save failed"
        print("✓ Save successful")
        
        # Load
        loaded = storage.load()
        assert loaded is not None, "Load failed"
        print("✓ Load successful")
        
        # Verify data
        assert loaded["version"] == "1.0.0"
        assert loaded["episodeCount"] == 100
        assert loaded["explorationRate"] == 0.5
        print("✓ Version and episode count correct")
        
        # Verify Q-Table
        loaded_q = {}
        for state_key, action_list in loaded["qTable"]:
            loaded_q[state_key] = {action: value for action, value in action_list}
        
        assert loaded_q == q_table
        print("✓ Q-Table preserved correctly")
        
    finally:
        shutil.rmtree(temp_dir)
    
    print("\nBasic test passed!\n")


def test_learner():
    """Test QLearner functionality"""
    print("Testing QLearner...")
    
    learner = QLearner()
    
    # Test episode
    learner.start_episode()
    assert learner.episode_count == 1
    print("✓ Episode started")
    
    # Test Q-value operations
    learner.set_q_value("state1", "jump", 0.5)
    value = learner.get_q_value("state1", "jump")
    assert value == 0.5
    print("✓ Q-value set/get works")
    
    # Test learning
    learner.set_q_value("state2", "idle", 1.0)
    learner.learn("state1", "jump", 1.0, "state2", False)
    
    # Q should increase
    new_value = learner.get_q_value("state1", "jump")
    assert new_value > 0.5
    print(f"✓ Learning works (Q increased from 0.5 to {new_value:.3f})")
    
    learner.end_episode()
    print("✓ Episode ended")
    
    print("\nQLearner test passed!\n")


def test_learner_save_load():
    """Test QLearner save/load integration"""
    print("Testing QLearner save/load integration...")
    
    temp_dir = tempfile.mkdtemp()
    
    try:
        storage = ModelStorage(temp_dir)
        learner = QLearner()
        
        # Train a bit
        learner.start_episode()
        learner.set_q_value("state1", "jump", 0.8)
        learner.set_q_value("state2", "bubble", 0.6)
        learner.end_episode()
        
        # Save
        result = learner.save(storage)
        assert result == True
        print("✓ Learner saved")
        
        # Load into new learner
        new_learner = QLearner()
        result = new_learner.load(storage)
        assert result == True
        print("✓ Learner loaded")
        
        # Verify
        assert new_learner.get_q_value("state1", "jump") == 0.8
        assert new_learner.get_q_value("state2", "bubble") == 0.6
        print("✓ Q-values preserved")
        
    finally:
        shutil.rmtree(temp_dir)
    
    print("\nIntegration test passed!\n")


def test_javascript_interop():
    """Test compatibility with JavaScript format"""
    print("Testing JavaScript interoperability...")
    
    temp_dir = tempfile.mkdtemp()
    
    try:
        # Simulate JavaScript-saved model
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
        
        storage = ModelStorage(temp_dir)
        js_model["checksum"] = storage._calculate_checksum(js_model)
        
        # Save as file
        file_path = os.path.join(temp_dir, "pitfall_bubble_ai_model.json")
        with open(file_path, 'w') as f:
            import json
            json.dump(js_model, f)
        
        # Load with Python
        loaded = storage.load()
        assert loaded is not None
        print("✓ JavaScript format loaded successfully")
        
        # Verify structure
        assert loaded["version"] == "1.0.0"
        assert loaded["episodeCount"] == 100
        print("✓ Data matches")
        
    finally:
        shutil.rmtree(temp_dir)
    
    print("\nJavaScript interoperability test passed!\n")


if __name__ == "__main__":
    print("=" * 60)
    print("Model Storage Python Implementation - Tests")
    print("=" * 60)
    print()
    
    try:
        test_basic_save_load()
        test_learner()
        test_learner_save_load()
        test_javascript_interop()
        
        print("=" * 60)
        print("All tests passed! ✓")
        print("=" * 60)
        
    except AssertionError as e:
        print(f"\n❌ Test failed: {e}")
        sys.exit(1)
    except Exception as e:
        print(f"\n❌ Unexpected error: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)