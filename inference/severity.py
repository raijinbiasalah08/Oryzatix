"""Compatibility entry point for legacy scan workers."""


def estimate(model_directory, pixels, disease_key, runner):
    """Return an unassessed result until a reviewed segmenter is available."""
    return None
