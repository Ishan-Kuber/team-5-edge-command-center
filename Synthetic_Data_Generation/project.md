# Project 5A – Generative Synthetic Data Pipeline

**Project Objective:**
Team 5A is developing an end-to-end **Generative Synthetic Data Pipeline** that transforms a small real-world image dataset into a large, validated, and labeled synthetic dataset for training AI-based object detection models. The generated dataset will be handed over to **Team 5B**, which will use it to train an Edge AI detection model, while **Team 5C** will build the monitoring dashboard.

## Our Scope

We are responsible for the complete data generation and preparation pipeline, including:

* Collecting and cleaning a small seed dataset (50–200 real images).
* Fine-tuning/using **Stable Diffusion with LoRA** to generate thousands of realistic synthetic images.
* Applying data augmentation (rotation, brightness, blur, scaling, etc.) to improve diversity.
* Validating generated images by removing duplicates, blurry images, and unrealistic outputs.
* Annotating images in **YOLO format** for object detection.
* Packaging the final dataset with train/validation/test splits for Team 5B.

## Proposed Workflow

**Real Dataset → Analysis → AI Image Generation → Validation → Augmentation → Annotation → Dataset Export**

## Technology Stack

* **Python**
* **Stable Diffusion + LoRA**
* **OpenCV**
* **Albumentations**
* **FastAPI**
* **Roboflow/CVAT**
* **GitHub + GitHub Actions**
* **Docker**
* **MLflow** (experiment tracking)

## Engineering Practices

Following the semester project guidelines, our module will include:

* Modular architecture with defined interfaces.
* Git-based collaborative workflow with code reviews.
* Automated testing and CI/CD.
* Documentation (SRS, Design Document, API Contract, Deployment Guide, and Final Report).
* Reproducible execution through Docker.

## Expected Deliverables

* Validated synthetic image dataset.
* YOLO-compatible annotations.
* Train/Validation/Test dataset package.
* Dataset configuration (`dataset.yaml`).
* Validation and quality report.
* API endpoints for dataset generation and export.
* Complete technical documentation.

## End Goal

Our objective is to build a **production-style AI data generation pipeline** that solves the problem of limited training data by creating high-quality synthetic datasets that improve the performance of downstream Edge AI object detection systems.

**Generated Dataset Link** : <https://drive.google.com/drive/folders/1GkCw2X7jRsVSWKl10aeQypA-5nslX_yJ?usp=drive_link>
