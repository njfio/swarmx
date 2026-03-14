#!/usr/bin/env python3
"""Simple hello world module.

This module provides a function that returns a greeting message.
It can be executed as a standalone script or imported as a module.
"""


def hello_world():
    """Return the greeting 'Hello World'.
    
    Returns:
        str: The string "Hello World"
    """
    return "Hello World"


if __name__ == "__main__":
    print(hello_world())