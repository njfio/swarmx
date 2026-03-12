#!/usr/bin/env python3
"""
Edge case tests for Model Storage Python implementation
"""

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'src'))

from ai.model_storage import ModelStorage, QLearner
import tempfile
import shutil

def test_empty_q_table():
    """Test saving and loading empty Q-Table"""
    print("Testing empty Q-Table...")
    
    temp_dir = tempfile.mkdtemp()
    
    try:
        storage = ModelStorage(temp_dir)
        
        # Save empty Q-Table
        result = storage.save(
            q_table={},
            stats={},
            episode_count=0
        )
        
        assert result == True
        print("✓ Empty Q-Table saved")
        
        # Load
        loaded = storage.load()
        assert loaded is not None
        assert len(loaded["qTable"]) == 0
        print("✓ Empty Q-Table loaded")
        
    finally:
        shutil.rmtree(temp_dir)
    
    print("✓ Empty Q-Table test passed\n")


def test_large_q_table():
    """Test handling of large Q-Table"""
    print("Testing large Q-Table...")
    
    temp_dir = tempfile.mkdtemp()
    
    try:
        storage = ModelStorage(temp_dir)
        
        # Create large Q-Table (1000 states)
        large_q_table = {}
        for i in range(1000):
            state_key = f"state_{i}"
            large_q_table[state_key] = {
                "jump": i * 0.1,
                "bubble": i * 0.2,
                "move_left": i * 0.05,
                "move_right": i * 0.15
            }
        
        # Save
        result = storage.save(
            q_table=large_q_table,
            stats={"averageReward": 1000},
            episode_count=10000
        )
        
        assert result == True
        print("✓ Large Q-Table saved")
        
        # Check file size
        import json
        file_path = os.path.join(temp_dir, "pitfall_bubble_ai_model.json")
        with open(file_path, 'r') as f:
            data = json.load(f)
        
        print(f"✓ File size: {len(data['qTable'])} states")
        
        # Load
        loaded = storage.load()
        assert loaded is not None
        assert len(loaded["qTable"]) == 1000
        print("✓ Large Q-Table loaded")
        
    finally:
        shutil.rmtree(temp_dir)
    
    print("✓ Large Q-Table test passed\n")


def test_special_characters_in_state_keys():
    """Test state keys with special characters"""
    print("Testing special characters in state keys...")
    
    temp_dir = tempfile.mkdtemp()
    
    try:
        storage = ModelStorage(temp_dir)
        
        # Q-Table with special characters
        q_table = {
            "state_with_spaces": {"jump": 0.5},
            "state.with.dots": {"bubble": 0.6},
            "state-with-dashes": {"move_left": 0.7},
            "state_underscore": {"move_right": 0.8},
            "state/with/slashes": {"idle": 0.9},
            "state_with_unicode_特殊字符": {"jump": 1.0}
        }
        
        # Save
        result = storage.save(q_table=q_table, stats={})
        assert result == True
        print("✓ Special characters saved")
        
        # Load
        loaded = storage.load()
        loaded_q = {}
        for state_key, action_list in loaded["qTable"]:
            loaded_q[state_key] = {action: value for action, value in action_list}
        
        assert loaded_q == q_table
        print("✓ Special characters preserved")
        
    finally:
        shutil.rmtree(temp_dir)
    
    print("✓ Special characters test passed\n")


def test_negative_q_values():
    """Test negative Q-values"""
    print("Testing negative Q-values...")
    
    temp_dir = tempfile.mkdtemp()
    
    try:
        storage = ModelStorage(temp_dir)
        
        # Q-Table with negative values
        q_table = {
            "state1": {"jump": -10.5, "bubble": -5.2},
            "state2": {"move_left": -100.0, "idle": -0.001}
        }
        
        # Save
        result = storage.save(q_table=q_table, stats={})
        assert result == True
        print("✓ Negative Q-values saved")
        
        # Load
        loaded = storage.load()
        loaded_q = {}
        for state_key, action_list in loaded["qTable"]:
            loaded_q[state_key] = {action: value for action, value in action_list}
        
        # Verify exact values
        assert loaded_q["state1"]["jump"] == -10.5
        assert loaded_q["state1"]["bubble"] == -5.2
        assert loaded_q["state2"]["move_left"] == -100.0
        assert loaded_q["state2"]["idle"] == -0.001
        print("✓ Negative Q-values preserved exactly")
        
    finally:
        shutil.rmtree(temp_dir)
    
    print("✓ Negative Q-values test passed\n")


def test_version_mismatch():
    """Test version mismatch handling"""
    print("Testing version mismatch...")
    
    temp_dir = tempfile.mkdtemp()
    
    try:
        storage = ModelStorage(temp_dir)
        
        # Create a model with different version
        import json
        file_path = os.path.join(temp_dir, "pitfall_bubble_ai_model.json")
        
        model = {
            "version": "0.9.0",  # Different version
            "timestamp": 1234567890000,
            "qTable": [["state1", [["jump", 0.5]]]],
            "episodeCount": 50,
            "explorationRate": 0.5,
            "episodeRewards": [],
            "stats": {}
        }
        
        # Add checksum
        model["checksum"] = storage._calculate_checksum(model)
        
        with open(file_path, 'w') as f:
            json.dump(model, f)
        
        # Load - should still work but warn
        loaded = storage.load()
        assert loaded is not None
        print("✓ Version mismatch handled (model loaded)")
        
    finally:
        shutil.rmtree(temp_dir)
    
    print("✓ Version mismatch test passed\n")


def test_corrupted_file():
    """Test corrupted file handling"""
    print("Testing corrupted file...")
    
    temp_dir = tempfile.mkdtemp()
    
    try:
        storage = ModelStorage(temp_dir)
        
        # Create corrupted file
        file_path = os.path.join(temp_dir, "pitfall_bubble_ai_model.json")
        with open(file_path, 'w') as f:
            f.write("This is not valid JSON {invalid}")
        
        # Load - should return None
        loaded = storage.load()
        assert loaded is None
        print("✓ Corrupted file detected")
        
    finally:
        shutil.rmtree(temp_dir)
    
    print("✓ Corrupted file test passed\n")


def test_learner_edge_cases():
    """Test QLearner edge cases"""
    print("Testing QLearner edge cases...")
    
    learner = QLearner()
    
    # Test with empty Q-Table
    action = learner.get_best_action("unknown_state")
    assert action in learner.actions
    print("✓ Empty Q-Table handled")
    
    # Test with all equal Q-values
    for action in learner.actions:
        learner.set_q_value("equal_state", action, 0.5)
    
    best = learner.get_best_action("equal_state")
    assert best in learner.actions
    print("✓ Equal Q-values handled")
    
    # Test terminal state learning
    learner.set_q_value("state1", "jump", 0.0)
    learner.learn("state1", "jump", -100.0, None, True)  # Death penalty
    value = learner.get_q_value("state1", "jump")
    assert value < 0  # Should be negative
    print("✓ Terminal state learning works")
    
    # Test exploration rate minimum
    for _ in range(1000):
        learner.start_episode()
        learner.end_episode()
    
    assert learner.exploration_rate >= learner.min_exploration_rate
    print(f"✓ Exploration rate minimum enforced: {learner.exploration_rate:.4f}")
    
    print("✓ QLearner edge cases test passed\n")


def test_file_permissions():
    """Test file permission handling"""
    print("Testing file permissions...")
    
    temp_dir = tempfile.mkdtemp()
    
    try:
        storage = ModelStorage(temp_dir)
        
        # Save a model
        result = storage.save(
            q_table={"state1": {"jump": 0.5}},
            stats={},
            episode_count=10
        )
        assert result == True
        
        # Make file read-only
        file_path = os.path.join(temp_dir, "pitfall_bubble_ai_model.json")
        os.chmod(file_path, 0o444)
        
        # Try to save again (should fail gracefully)
        result = storage.save(
            q_table={"state1": {"jump": 0.6}},
            stats={},
            episode_count=20
        )
        
        # Should either succeed (if we can overwrite) or fail gracefully
        print(f"✓ Save with read-only file: {'succeeded' if result else 'failed gracefully'}")
        
        # Restore permissions for cleanup
        os.chmod(file_path, 0o644)
        
    finally:
        shutil.rmtree(temp_dir)
    
    print("✓ File permissions test passed\n")


if __name__ == "__main__":
    print("=" * 60)
    print("Model Storage Python - Edge Case Tests")
    print("=" * 60)
    print()
    
    try:
        test_empty_q_table()
        test_large_q_table()
        test_special_characters_in_state_keys()
        test_negative_q_values()
        test_version_mismatch()
        test_corrupted_file()
        test_learner_edge_cases()
        test_file_permissions()
        
        print("=" * 60)
        print("All edge case tests passed! ✓")
        print("=" * 60)
        
    except AssertionError as e:
        print(f"\n❌ Test failed: {e}")
        sys.exit(1)
    except Exception as e:
        print(f"\n❌ Unexpected error: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)