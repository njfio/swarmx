#!/usr/bin/env python3
"""Unit tests for the hello module.

This module contains comprehensive unit tests for the hello_world function,
including edge cases for whitespace handling, encoding, and return value validation.
"""

import unittest
import sys
import os

# Add the current directory to the path to ensure hello.py can be imported
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import hello


class TestHelloWorld(unittest.TestCase):
    """Test case class for hello_world function."""

    def test_hello_world_returns_correct_string(self):
        """Test that hello_world returns exactly 'Hello World'."""
        result = hello.hello_world()
        self.assertEqual(result, "Hello World")
    
    def test_hello_world_return_type(self):
        """Test that hello_world returns a string type."""
        result = hello.hello_world()
        self.assertIsInstance(result, str)
    
    def test_hello_world_not_empty(self):
        """Test that hello_world doesn't return empty string or None."""
        result = hello.hello_world()
        self.assertIsNotNone(result)
        self.assertNotEqual(result, "")
        self.assertTrue(len(result) > 0)
    
    def test_hello_world_no_leading_whitespace(self):
        """Test that returned string has no leading whitespace."""
        result = hello.hello_world()
        self.assertEqual(result, result.lstrip())
    
    def test_hello_world_no_trailing_whitespace(self):
        """Test that returned string has no trailing whitespace."""
        result = hello.hello_world()
        self.assertEqual(result, result.rstrip())
    
    def test_hello_world_exact_case(self):
        """Test that hello_world returns the string with exact capitalization."""
        result = hello.hello_world()
        self.assertEqual(result, "Hello World")
        self.assertNotEqual(result, "hello world")
        self.assertNotEqual(result, "HELLO WORLD")
        self.assertNotEqual(result, "Hello world")
    
    def test_hello_world_consistent_calls(self):
        """Test that multiple calls to hello_world return the same value."""
        result1 = hello.hello_world()
        result2 = hello.hello_world()
        result3 = hello.hello_world()
        self.assertEqual(result1, result2)
        self.assertEqual(result2, result3)
        self.assertEqual(result1, result3)
    
    def test_hello_world_encoding(self):
        """Test that the returned string can be properly encoded as UTF-8."""
        result = hello.hello_world()
        try:
            encoded = result.encode('utf-8')
            decoded = encoded.decode('utf-8')
            self.assertEqual(result, decoded)
        except UnicodeError:
            self.fail("hello_world() returned string that cannot be UTF-8 encoded")
    
    def test_hello_world_contains_expected_words(self):
        """Test that the returned string contains the expected words."""
        result = hello.hello_world()
        self.assertIn("Hello", result)
        self.assertIn("World", result)
    
    def test_hello_world_exact_length(self):
        """Test that hello_world returns a string of expected length."""
        result = hello.hello_world()
        # "Hello World" should be exactly 11 characters
        self.assertEqual(len(result), 11)


if __name__ == '__main__':
    unittest.main()