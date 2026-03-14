#!/usr/bin/env python3
"""
Unit tests for the hello module.

This module contains comprehensive unit tests for the hello.py script,
testing both the main() function and script execution behavior.
"""

import unittest
import sys
import os
from io import StringIO
from unittest.mock import patch

# Add the current directory to the Python path to ensure proper imports
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import hello


class TestHelloScript(unittest.TestCase):
    """Test cases for the hello module."""

    def test_main_function_exists(self):
        """Test that the main function exists and is callable."""
        self.assertTrue(hasattr(hello, 'main'))
        self.assertTrue(callable(hello.main))

    def test_main_function_prints_hello_world(self):
        """Test that main() prints 'Hello, World!' to stdout."""
        with patch('sys.stdout', new_callable=StringIO) as mock_stdout:
            hello.main()
            output = mock_stdout.getvalue()
            self.assertEqual(output.strip(), "Hello, World!")

    def test_main_function_prints_with_newline(self):
        """Test that main() prints with a trailing newline."""
        with patch('sys.stdout', new_callable=StringIO) as mock_stdout:
            hello.main()
            output = mock_stdout.getvalue()
            self.assertTrue(output.endswith('\n'))

    def test_main_function_no_return_value(self):
        """Test that main() returns None (implicit)."""
        result = hello.main()
        self.assertIsNone(result)

    def test_main_function_no_side_effects(self):
        """Test that main() only affects stdout, no other side effects."""
        with patch('sys.stdout', new_callable=StringIO):
            # Capture any potential stderr output
            with patch('sys.stderr', new_callable=StringIO) as mock_stderr:
                hello.main()
                stderr_output = mock_stderr.getvalue()
                self.assertEqual(stderr_output, "")

    def test_main_function_consistent_output(self):
        """Test that main() produces consistent output across multiple calls."""
        outputs = []
        for _ in range(3):
            with patch('sys.stdout', new_callable=StringIO) as mock_stdout:
                hello.main()
                outputs.append(mock_stdout.getvalue())
        
        # All outputs should be identical
        self.assertTrue(all(output == outputs[0] for output in outputs))

    def test_main_function_output_encoding(self):
        """Test that the output can be properly encoded/decoded."""
        with patch('sys.stdout', new_callable=StringIO) as mock_stdout:
            hello.main()
            output = mock_stdout.getvalue()
            
            try:
                encoded = output.encode('utf-8')
                decoded = encoded.decode('utf-8')
                self.assertEqual(output, decoded)
            except (UnicodeEncodeError, UnicodeDecodeError):
                self.fail("Output encoding/decoding failed")

    def test_module_docstring_exists(self):
        """Test that the module has a docstring."""
        self.assertIsNotNone(hello.__doc__)
        self.assertTrue(len(hello.__doc__.strip()) > 0)

    def test_main_function_docstring_exists(self):
        """Test that the main function has a docstring."""
        self.assertIsNotNone(hello.main.__doc__)
        self.assertTrue(len(hello.main.__doc__.strip()) > 0)

    def test_script_execution_behavior(self):
        """Test the script's if __name__ == '__main__' behavior."""
        # This test verifies that the script structure is correct
        # We can't easily test the actual execution without subprocess
        # but we can verify the structure exists
        
        with open('hello.py', 'r') as f:
            content = f.read()
        
        self.assertIn('if __name__ == "__main__":', content)
        self.assertIn('main()', content)


class TestHelloScriptIntegration(unittest.TestCase):
    """Integration tests for the hello script."""

    def test_script_execution_via_subprocess(self):
        """Test running the script as a subprocess."""
        import subprocess
        
        try:
            result = subprocess.run(
                [sys.executable, 'hello.py'],
                capture_output=True,
                text=True,
                timeout=5
            )
            
            self.assertEqual(result.returncode, 0)
            self.assertEqual(result.stdout.strip(), "Hello, World!")
            self.assertEqual(result.stderr.strip(), "")
            
        except subprocess.TimeoutExpired:
            self.fail("Script execution timed out")
        except FileNotFoundError:
            self.fail("Could not find hello.py script")

    def test_script_shebang_line(self):
        """Test that the script has the correct shebang line."""
        with open('hello.py', 'r') as f:
            first_line = f.readline().strip()
        
        self.assertTrue(first_line.startswith('#!'))
        self.assertIn('python', first_line.lower())


if __name__ == "__main__":
    unittest.main()