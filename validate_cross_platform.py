#!/usr/bin/env python3
"""
Cross-platform validation script for hello.py module.

This script performs comprehensive validation to ensure the hello.py module
works correctly across different platforms and Python versions.
"""

import sys
import os
import subprocess
import platform
import time

def run_validation():
    """Run comprehensive validation tests."""
    print("=" * 60)
    print("CROSS-PLATFORM VALIDATION FOR HELLO.PY MODULE")
    print("=" * 60)
    
    # System information
    print(f"Platform: {platform.platform()}")
    print(f"Python version: {sys.version}")
    print(f"Python executable: {sys.executable}")
    print(f"Operating system: {os.name}")
    print(f"Current directory: {os.getcwd()}")
    print()
    
    # Test 1: Direct script execution
    print("Test 1: Direct script execution")
    print("-" * 30)
    try:
        result = subprocess.run([sys.executable, "hello.py"], 
                               capture_output=True, text=True, timeout=5)
        if result.returncode == 0:
            output = result.stdout.strip()
            print(f"✅ SUCCESS: Output = '{output}'")
            if output == "Hello World":
                print("✅ PASS: Correct output")
            else:
                print(f"❌ FAIL: Expected 'Hello World', got '{output}'")
        else:
            print(f"❌ FAIL: Script failed with return code {result.returncode}")
            print(f"Error: {result.stderr}")
    except Exception as e:
        print(f"❌ FAIL: Exception occurred: {e}")
    print()
    
    # Test 2: Module import and function call
    print("Test 2: Module import and function call")
    print("-" * 40)
    try:
        import hello
        result = hello.hello_world()
        print(f"✅ SUCCESS: Function result = '{result}'")
        if result == "Hello World":
            print("✅ PASS: Correct function output")
        else:
            print(f"❌ FAIL: Expected 'Hello World', got '{result}'")
    except Exception as e:
        print(f"❌ FAIL: Import or function call failed: {e}")
    print()
    
    # Test 3: Unit tests execution
    print("Test 3: Unit tests execution")
    print("-" * 30)
    try:
        result = subprocess.run([sys.executable, "-m", "unittest", "test_hello", "-v"], 
                               capture_output=True, text=True, timeout=10)
        if result.returncode == 0:
            print("✅ SUCCESS: All unit tests passed")
            # Count the number of tests
            output_lines = result.stderr.split('\n')
            test_count = len([line for line in output_lines if line.strip().startswith('test_')])
            print(f"✅ Executed {test_count} tests successfully")
        else:
            print(f"❌ FAIL: Unit tests failed with return code {result.returncode}")
            print(f"Error output: {result.stderr}")
    except Exception as e:
        print(f"❌ FAIL: Unit test execution failed: {e}")
    print()
    
    # Test 4: Performance validation
    print("Test 4: Performance validation")
    print("-" * 32)
    try:
        import hello
        start_time = time.time()
        for _ in range(1000):
            result = hello.hello_world()
        end_time = time.time()
        
        execution_time = (end_time - start_time) * 1000  # Convert to ms
        print(f"✅ SUCCESS: 1000 calls completed in {execution_time:.2f}ms")
        if execution_time < 100:  # Should be well under 100ms for 1000 calls
            print("✅ PASS: Performance requirements met")
        else:
            print(f"⚠️  WARNING: Performance may be suboptimal ({execution_time:.2f}ms)")
    except Exception as e:
        print(f"❌ FAIL: Performance test failed: {e}")
    print()
    
    # Test 5: Encoding compatibility
    print("Test 5: Encoding compatibility")
    print("-" * 33)
    try:
        import hello
        result = hello.hello_world()
        
        # Test various encodings
        encodings = ['utf-8', 'ascii', 'latin1']
        for encoding in encodings:
            try:
                encoded = result.encode(encoding)
                decoded = encoded.decode(encoding)
                if decoded == result:
                    print(f"✅ PASS: {encoding} encoding/decoding")
                else:
                    print(f"❌ FAIL: {encoding} encoding/decoding mismatch")
            except Exception as enc_e:
                print(f"❌ FAIL: {encoding} encoding failed: {enc_e}")
    except Exception as e:
        print(f"❌ FAIL: Encoding test setup failed: {e}")
    print()
    
    print("=" * 60)
    print("VALIDATION COMPLETE")
    print("=" * 60)

if __name__ == "__main__":
    run_validation()